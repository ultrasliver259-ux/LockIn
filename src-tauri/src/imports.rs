use crate::{Course, Result, Store, DB};
use rusqlite::params;
use serde::{Deserialize, Serialize};

const INVALID: &str = "INVALID_IMPORT";
const SOURCE: &str = "INVALID_SOURCE";
const MAX_MS: u64 = 8_640_000_000_000_000;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Attendance {
    #[serde(deserialize_with = "Option::deserialize")]
    course_id: Option<String>,
    #[serde(deserialize_with = "Option::deserialize")]
    date: Option<i64>,
    status: String,
    #[serde(deserialize_with = "Option::deserialize")]
    excused: Option<bool>,
    label: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Provenance {
    pub source: String,
    format: String,
    imported_at: i64,
    #[serde(deserialize_with = "Option::deserialize")]
    exported_at: Option<i64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseOrigin {
    course_id: String,
    source: String,
    format: String,
    imported_at: i64,
    exported_at: Option<i64>,
}
#[derive(Serialize)]
pub struct Metadata {
    provenance: Vec<CourseOrigin>,
    attendance: Vec<Attendance>,
}

fn identifier(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_'))
}
fn valid_date(ms: i64) -> bool {
    ms.unsigned_abs() <= MAX_MS
}

impl Store {
    pub fn save_import(
        &self,
        courses: Vec<Course>,
        attendance: Vec<Attendance>,
        provenance: Provenance,
    ) -> Result<()> {
        let source = provenance.source.clone();
        self.write_source(&source, courses, attendance, Some(provenance), false)
    }
    pub fn replace_source(
        &self,
        source: &str,
        courses: Vec<Course>,
        attendance: Vec<Attendance>,
        provenance: Option<Provenance>,
    ) -> Result<()> {
        self.write_source(source, courses, attendance, provenance, true)
    }
    fn write_source(
        &self,
        source: &str,
        courses: Vec<Course>,
        attendance: Vec<Attendance>,
        origin: Option<Provenance>,
        replace: bool,
    ) -> Result<()> {
        let prefix = format!("{source}:");
        if !identifier(source)
            || courses.iter().any(|c| {
                !c.id.starts_with(&prefix)
                    || c.id[prefix.len()..].trim().is_empty()
                    || c.id.contains('\0')
            })
        {
            return Err(SOURCE);
        }
        if courses.is_empty() || courses.iter().any(|c| c.assignments.is_empty()) {
            return Err(INVALID);
        }
        if let Some(p) = &origin {
            if p.source != source {
                return Err(SOURCE);
            }
            if !identifier(&p.format)
                || !valid_date(p.imported_at)
                || !p.exported_at.is_none_or(valid_date)
            {
                return Err(INVALID);
            }
        } else if !attendance.is_empty() {
            return Err(INVALID);
        }
        let mut db = self.0.lock().map_err(|_| DB)?;
        let tx = db.transaction().map_err(|_| DB)?;
        if replace {
            // Literal prefix comparison keeps underscores and case significant.
            let keep: Vec<_> = courses.iter().map(|c| &c.id).collect();
            tx.execute(
                "DELETE FROM courses WHERE substr(id,1,length(?1))=?1
  AND id NOT IN (SELECT value FROM json_each(?2))",
                params![prefix, serde_json::to_string(&keep).map_err(|_| INVALID)?],
            )
            .map_err(|_| DB)?;
            if origin.is_some() {
                tx.execute("DELETE FROM attendance WHERE source=?", [source])
                    .map_err(|_| DB)?;
            }
        }
        Self::upsert(&tx, &courses)?;
        if let Some(p) = origin {
            for c in &courses {
                tx.execute(
                    "INSERT OR REPLACE INTO import_provenance
 (course_id,source,format,imported_at,exported_at) VALUES (?,?,?,?,?)",
                    params![c.id, source, p.format, p.imported_at, p.exported_at],
                )
                .map_err(|_| DB)?;
            }
        }
        let ids: std::collections::HashSet<_> = courses.iter().map(|c| &c.id).collect();
        for a in attendance {
            if a.course_id.as_ref().is_some_and(|id| !ids.contains(id))
                || !a.date.is_none_or(valid_date)
                || !matches!(
                    a.status.as_str(),
                    "present" | "absent" | "tardy" | "excused" | "other"
                )
                || a.label.trim().is_empty()
                || a.label.chars().count() > 80
                || a.label.chars().any(char::is_control)
            {
                return Err(INVALID);
            }
            tx.execute(
                "INSERT INTO attendance(source,course_id,record) VALUES (?,?,?)
 ON CONFLICT(source,record) DO NOTHING",
                params![
                    source,
                    a.course_id,
                    serde_json::to_string(&a).map_err(|_| INVALID)?
                ],
            )
            .map_err(|_| DB)?;
        }
        tx.commit().map_err(|_| DB)
    }
    pub fn import_metadata(&self, source: &str) -> Result<Metadata> {
        if !identifier(source) {
            return Err(SOURCE);
        }
        let db = self.0.lock().map_err(|_| DB)?;
        let mut stmt=db.prepare("SELECT course_id,source,format,imported_at,exported_at FROM import_provenance WHERE source=? ORDER BY course_id").map_err(|_|DB)?;
        let provenance = stmt
            .query_map([source], |r| {
                Ok(CourseOrigin {
                    course_id: r.get(0)?,
                    source: r.get(1)?,
                    format: r.get(2)?,
                    imported_at: r.get(3)?,
                    exported_at: r.get(4)?,
                })
            })
            .map_err(|_| DB)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|_| DB)?;
        let mut stmt = db
            .prepare("SELECT record FROM attendance WHERE source=? ORDER BY record")
            .map_err(|_| DB)?;
        let rows = stmt
            .query_map([source], |r| r.get::<_, String>(0))
            .map_err(|_| DB)?;
        let attendance = rows
            .map(|row| serde_json::from_str(&row.map_err(|_| DB)?).map_err(|_| DB))
            .collect::<Result<Vec<_>>>()?;
        Ok(Metadata {
            provenance,
            attendance,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use serde_json::json;
    fn course(id: &str) -> Course {
        serde_json::from_value(json!({"id":id,"title":"Synthetic","credits":1,"weights":{"lab":1},"assignments":[{"id":"task","title":"Lab","status":"submitted","possible":5,"due":null,"category":"lab"}]})).unwrap()
    }
    fn origin() -> Provenance {
        Provenance {
            source: "test_a".into(),
            format: "html".into(),
            imported_at: 42,
            exported_at: None,
        }
    }
    fn event(id: &str) -> Attendance {
        Attendance {
            course_id: Some(id.into()),
            date: Some(40),
            status: "absent".into(),
            excused: Some(true),
            label: "Excused".into(),
        }
    }
    fn db() -> Store {
        Store::open(Connection::open_in_memory().unwrap()).unwrap()
    }
    #[test]
    fn failed_migration_does_not_publish_partial_schema() {
        let uri = "file:lockin-v2-rollback?mode=memory&cache=shared";
        let observer = Connection::open(uri).unwrap();
        observer
            .execute_batch(include_str!("../schema.sql"))
            .unwrap();
        observer
            .execute_batch("CREATE TABLE attendance(conflict TEXT);")
            .unwrap();
        assert!(Store::open(Connection::open(uri).unwrap()).is_err());
        assert_eq!(
            observer
                .query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            observer
                .query_row(
                    "SELECT count(*) FROM sqlite_master WHERE name='import_provenance'",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .unwrap(),
            0
        );
    }
    #[test]
    fn upgrade_v2_preserves_saved_data() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(include_str!("../schema.sql")).unwrap();
        let mut old = course("legacy");
        old.assignments[0].status = "pending".into();
        conn.execute(
            "INSERT INTO courses VALUES('legacy',?)",
            [serde_json::to_string(&old).unwrap()],
        )
        .unwrap();
        conn.execute_batch("INSERT INTO budget VALUES(1,50); INSERT INTO usage(provider,model,tokens,micros) VALUES ('p','m',3,7)").unwrap();
        let db = Store::open(conn).unwrap();
        assert_eq!(db.courses().unwrap()[0].id, "legacy");
        assert_eq!(db.usage().unwrap().micros, 7);
        assert!(db.reserve("p", "m", 50, 100).is_err());
        assert_eq!(
            db.0.lock()
                .unwrap()
                .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            3
        );
    }
    #[test]
    fn repeated_import_and_delete() {
        let db = db();
        for _ in 0..2 {
            db.save_import(vec![course("test_a:1")], vec![event("test_a:1")], origin())
                .unwrap();
        }
        db.save(vec![course("test_a:1")]).unwrap();
        let data = db.import_metadata("test_a").unwrap();
        assert_eq!(data.attendance.len(), 1);
        assert_eq!(data.provenance[0].imported_at, 42);
        assert_eq!(db.courses().unwrap()[0].assignments[0].status, "submitted");
        db.delete_course("test_a:1").unwrap();
        let data = db.import_metadata("test_a").unwrap();
        assert!(data.attendance.is_empty() && data.provenance.is_empty());
    }
    #[test]
    fn source_is_literal_and_replace_is_atomic() {
        let db = db();
        db.save(vec![
            course("testXa:1"),
            course("Test_a:2"),
            course("test_a2:1"),
            course("local"),
        ])
        .unwrap();
        db.save_import(
            vec![course("test_a:old")],
            vec![event("test_a:old")],
            origin(),
        )
        .unwrap();
        for courses in [
            vec![],
            vec![course("other:1")],
            vec![course("test_a:1"), course("test_a:1")],
        ] {
            assert!(db.replace_source("test_a", courses, vec![], None).is_err());
        }
        assert!(db
            .replace_source(
                "test_a",
                vec![course("test_a:1")],
                vec![event("other:1")],
                Some(origin())
            )
            .is_err());
        assert_eq!(db.import_metadata("test_a").unwrap().attendance.len(), 1);
        assert!(db.courses().unwrap().iter().any(|c| c.id == "test_a:old"));
        for _ in 0..2 {
            db.replace_source("test_a", vec![course("test_a:1")], vec![], Some(origin()))
                .unwrap();
        }
        let all = db.courses().unwrap();
        assert_eq!(all.len(), 5);
        assert!(all.iter().any(|c| c.id == "test_a:1"));
        assert!(!all.iter().any(|c| c.id == "test_a:old"));
        assert!(db.import_metadata("test_a").unwrap().attendance.is_empty());
    }
}
