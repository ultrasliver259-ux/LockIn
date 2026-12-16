CREATE TABLE IF NOT EXISTS courses (
 id TEXT PRIMARY KEY NOT NULL,
 snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
);
CREATE TABLE IF NOT EXISTS usage (
 id INTEGER PRIMARY KEY,
 created INTEGER NOT NULL DEFAULT(unixepoch()),
 provider TEXT NOT NULL,
 model TEXT NOT NULL,
 tokens INTEGER,
 micros INTEGER NOT NULL CHECK(micros >= 0)
);
PRAGMA user_version=1;
