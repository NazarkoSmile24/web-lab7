import express from 'express';
import { program } from 'commander';
import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import pg from 'pg';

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

const pool = new pg.Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.POSTGRES_DB,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD
});

async function start() {
    await fs.mkdir(options.photos, { recursive: true });

    await pool.query('SELECT 1');

    console.log('Connected to PostgreSQL');

    app.listen(port, options.host, () => {
        console.log(`Server running on http://${options.host}:${port}`);
        console.log(`Photos directory: ${options.photos}`);
    });
}

start().catch((error) => {
    console.error('Startup error:', error.message);
    process.exit(1);
});