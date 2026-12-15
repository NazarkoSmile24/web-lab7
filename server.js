import express from 'express';
import { program } from 'commander';
import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import pg from 'pg';
import multer from 'multer';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import swaggerUi from 'swagger-ui-express';
import openapi from './openapi.js';

dotenv.config({ quiet: true });

program
    .requiredOption('--host <address>', 'Server address')
    .requiredOption('--port <number>', 'Server port')
    .requiredOption('--photos <directory>', 'Photos directory');

program.parse();

const options = program.opts();
const port = Number(options.port);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
    program.error('Port must be an integer from 1 to 65535');
}

const app = express();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024
    }
});

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function requireType(type) {
    return (req, res, next) => {
        if (!req.is(type)) {
            return next(
                new HttpError(415, 'Unsupported content type')
            );
        }

        next();
    };
}

const pool = new pg.Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.POSTGRES_DB,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD
});

function toItem(row) {
    return {
        id: row.id,
        name: row.name,
        description: row.description,
        photoUrl: row.photo_filename
            ? `/api/items/${row.id}/photo`
            : null
    };
}

function detectPhotoType(buffer) {
    if (
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
    ) {
        return { extension: 'jpg', mime: 'image/jpeg' };
    }

    if (
        buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
        )
    ) {
        return { extension: 'png', mime: 'image/png' };
    }

    if (
        buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
        return { extension: 'webp', mime: 'image/webp' };
    }

    return null;
}

async function savePhoto(file) {
    if (!file) {
        return null;
    }

    const type = detectPhotoType(file.buffer);

    if (!type) {
        throw new HttpError(415, 'Unsupported image format');
    }

    const filename = `${randomUUID()}.${type.extension}`;

    await fs.writeFile(
        path.join(options.photos, filename),
        file.buffer,
        { flag: 'wx' }
    );

    return {
        filename,
        mimetype: type.mime
    };
}

async function removePhoto(filename) {
    if (filename) {
        await fs.rm(
            path.join(options.photos, filename),
            { force: true }
        );
    }
}

app.post(
    '/api/items',
    requireType('multipart/form-data'),
    upload.single('photo'),
    async (req, res) => {
        const name = req.body.inventory_name;
        const description = req.body.description ?? '';

        if (
            typeof name !== 'string' ||
            !name.trim() ||
            name.trim().length > 255
        ) {
            throw new HttpError(
                400,
                'Name is required and must not exceed 255 characters'
            );
        }

        if (typeof description !== 'string') {
            throw new HttpError(400, 'Invalid description');
        }

        const photo = await savePhoto(req.file);

        let result;

        try {
            result = await pool.query(
                `INSERT INTO items
                    (name, description, photo_filename, photo_mimetype)
                 VALUES ($1, $2, $3, $4)
                 RETURNING *`,
                [
                    name.trim(),
                    description,
                    photo?.filename ?? null,
                    photo?.mimetype ?? null
                ]
            );
        } catch (error) {
            await removePhoto(photo?.filename);
            throw error;
        }

        const item = toItem(result.rows[0]);

        res
            .location(`/api/items/${item.id}`)
            .status(201)
            .json(item);
    }
);

app.get('/api/items', async (req, res) => {
    const result = await pool.query(
        'SELECT * FROM items ORDER BY id'
    );

    res.status(200).json(
        result.rows.map(toItem)
    );
});

app.get('/api/items/:id', async (req, res) => {
    const id = parseId(req.params.id);

    const result = await pool.query(
        'SELECT * FROM items WHERE id = $1',
        [id]
    );

    if (result.rows.length === 0) {
        throw new HttpError(404, 'Item not found');
    }

    res.status(200).json(
        toItem(result.rows[0])
    );
});

function parseId(value) {
    if (!/^[1-9]\d*$/.test(value)) {
        throw new HttpError(400, 'Invalid item ID');
    }

    const id = Number(value);

    if (!Number.isSafeInteger(id) || id > 2147483647) {
        throw new HttpError(400, 'Invalid item ID');
    }

    return id;
}

app.patch(
    '/api/items/:id',
    requireType('application/json'),
    express.json({ limit: '100kb' }),
    async (req, res) => {
        const id = parseId(req.params.id);
        const body = req.body;

        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            throw new HttpError(400, 'Invalid request body');
        }

        const fields = Object.keys(body);

        if (
            fields.length === 0 ||
            fields.some(field => !['name', 'description'].includes(field))
        ) {
            throw new HttpError(400, 'Invalid fields');
        }

        const { name, description } = body;

        if (
            fields.includes('name') &&
            (
                typeof name !== 'string' ||
                !name.trim() ||
                name.trim().length > 255
            )
        ) {
            throw new HttpError(400, 'Invalid name');
        }

        if (
            fields.includes('description') &&
            typeof description !== 'string'
        ) {
            throw new HttpError(400, 'Invalid description');
        }

        const result = await pool.query(
            `UPDATE items
             SET name = COALESCE($1, name),
                 description = COALESCE($2, description)
             WHERE id = $3
             RETURNING *`,
            [
                name?.trim() ?? null,
                description ?? null,
                id
            ]
        );

        if (result.rows.length === 0) {
            throw new HttpError(404, 'Item not found');
        }

        res.status(200).json(toItem(result.rows[0]));
    }
);

app.get('/api/items/:id/photo', async (req, res) => {
    const id = parseId(req.params.id);

    const result = await pool.query(
        'SELECT * FROM items WHERE id = $1',
        [id]
    );

    if (result.rows.length === 0) {
        throw new HttpError(404, 'Item not found');
    }

    const item = result.rows[0];

    if (!item.photo_filename) {
        throw new HttpError(404, 'Photo not found');
    }

    let photo;

    try {
        photo = await fs.readFile(
            path.join(options.photos, item.photo_filename)
        );
    } catch (error) {
        if (error.code === 'ENOENT') {
            throw new HttpError(404, 'Photo not found');
        }

        throw error;
    }

    res.set('Content-Type', item.photo_mimetype);
    res.set('Content-Disposition', 'inline');
    res.status(200).send(photo);
});

app.put(
    '/api/items/:id/photo',
    requireType('multipart/form-data'),
    upload.single('photo'),
    async (req, res) => {
        const id = parseId(req.params.id);

        if (!req.file) {
            throw new HttpError(400, 'Photo is required');
        }

        const client = await pool.connect();

        let photo = null;
        let oldFilename = null;

        try {
            await client.query('BEGIN');

            const result = await client.query(
                'SELECT * FROM items WHERE id = $1 FOR UPDATE',
                [id]
            );

            if (result.rows.length === 0) {
                throw new HttpError(404, 'Item not found');
            }

            oldFilename = result.rows[0].photo_filename;

            photo = await savePhoto(req.file);

            await client.query(
                `UPDATE items
                 SET photo_filename = $1,
                     photo_mimetype = $2
                 WHERE id = $3`,
                [photo.filename, photo.mimetype, id]
            );

            await client.query('COMMIT');

        } catch (error) {
            await client.query('ROLLBACK');
            await removePhoto(photo?.filename);
            throw error;

        } finally {
            client.release();
        }

        await removePhoto(oldFilename);

        res.status(204).end();
    }
);

app.delete('/api/items/:id', async (req, res) => {
    const id = parseId(req.params.id);

    const result = await pool.query(
        'DELETE FROM items WHERE id = $1 RETURNING *',
        [id]
    );

    if (result.rows.length === 0) {
        throw new HttpError(404, 'Item not found');
    }

    await removePhoto(result.rows[0].photo_filename);

    res.status(204).end();
});

app.get('/register', (req, res) => {
    res.sendFile(
        path.resolve('forms', 'RegisterForm.html')
    );
});

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

app.get('/search', (req, res) => {
    res.sendFile(
        path.resolve('forms', 'SearchForm.html')
    );
});

app.post(
    '/search',
    requireType('application/x-www-form-urlencoded'),
    express.urlencoded({
        extended: false,
        limit: '100kb'
    }),
    async (req, res) => {
        if (typeof req.body?.id !== 'string') {
            throw new HttpError(400, 'Invalid item ID');
        }

        const id = parseId(req.body.id);
        const includePhoto = req.body.includePhoto === 'on';

        const result = await pool.query(
            'SELECT * FROM items WHERE id = $1',
            [id]
        );

        if (result.rows.length === 0) {
            throw new HttpError(404, 'Item not found');
        }

        const item = toItem(result.rows[0]);

        const photoLink = includePhoto && item.photoUrl
            ? `<p><a href="${item.photoUrl}">Переглянути фотографію</a></p>`
            : '';

        res.status(200).type('html').send(`
            <!DOCTYPE html>
            <html lang="uk">
            <head>
                <meta charset="UTF-8">
                <title>Результат пошуку</title>
            </head>
            <body>
                <h2>Результат пошуку</h2>
                <p>ID: ${item.id}</p>
                <p>Назва: ${escapeHtml(item.name)}</p>
                <p>Опис: ${escapeHtml(item.description)}</p>
                ${photoLink}
                <p><a href="/search">Повернутися до пошуку</a></p>
            </body>
            </html>
        `);
    }
);

function methodNotAllowed(methods) {
    return (req, res) => {
        res.set('Allow', methods.join(', '));

        res.status(405).json({
            error: 'Method not allowed'
        });
    };
}

app.all(
    '/api/items',
    methodNotAllowed(['GET', 'HEAD', 'POST'])
);

app.all(
    '/api/items/:id',
    methodNotAllowed(['GET', 'HEAD', 'PATCH', 'DELETE'])
);

app.all(
    '/api/items/:id/photo',
    methodNotAllowed(['GET', 'HEAD', 'PUT'])
);

app.all(
    '/register',
    methodNotAllowed(['GET', 'HEAD'])
);

app.all(
    '/search',
    methodNotAllowed(['GET', 'HEAD', 'POST'])
);

app.all('/docs/', (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) {
        return methodNotAllowed(['GET', 'HEAD'])(req, res);
    }

    next();
});

app.use('/docs', swaggerUi.serve);
app.get('/docs/', swaggerUi.setup(openapi));

app.use((req, res) => {
    res.status(404).json({
        error: 'Route not found'
    });
});

app.use((error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    if (error instanceof multer.MulterError) {
        const status = [
            'LIMIT_FILE_SIZE',
            'LIMIT_FIELD_VALUE'
        ].includes(error.code) ? 413 : 400;

        return res.status(status).json({
            error: error.message
        });
    }

    if (error instanceof HttpError) {
        return res.status(error.status).json({
            error: error.message
        });
    }

    if (
        error.message?.includes('Multipart:') ||
        error.message === 'Unexpected end of form'
    ) {
        return res.status(400).json({
            error: 'Invalid multipart form'
        });
    }

    if ([400, 413, 415].includes(error.status)) {
        return res.status(error.status).json({
            error: error.message
        });
    }

    console.error(error);

    res.status(500).json({
        error: 'Internal server error'
    });
});

async function start() {
    await fs.mkdir(options.photos, { recursive: true });

    await pool.query('SELECT 1');

    console.log('Connected to PostgreSQL');
    
    // PostgreSQL connection established successfully.
    app.listen(port, options.host, () => {
        console.log(`Server running on http://${options.host}:${port}`);
        console.log(`Photos directory: ${options.photos}`);
    });
}

start().catch((error) => {
    console.error('Startup error:', error.message);
    process.exit(1);
});