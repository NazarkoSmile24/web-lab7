CREATE TABLE IF NOT EXISTS items (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(255) NOT NULL CHECK (TRIM(name) <> ''),
    description TEXT NOT NULL DEFAULT '',
    photo_filename TEXT,
    photo_mimetype TEXT,

    CHECK (
        (photo_filename IS NULL AND photo_mimetype IS NULL)
        OR
        (photo_filename IS NOT NULL AND photo_mimetype IS NOT NULL)
    )
);