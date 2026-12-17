CREATE TABLE import_provenance (
  course_id TEXT PRIMARY KEY NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  format TEXT NOT NULL,
  imported_at INTEGER NOT NULL,
  exported_at INTEGER
);
CREATE INDEX provenance_source ON import_provenance(source);
CREATE TABLE attendance (
  source TEXT NOT NULL,
  course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
  record TEXT NOT NULL CHECK(json_valid(record)),
  PRIMARY KEY(source, record)
);
PRAGMA user_version=3;
