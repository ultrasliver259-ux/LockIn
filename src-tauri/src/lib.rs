use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
pub mod chatgpt;
pub mod classroom;
pub mod imports;
pub mod responses_stream;
pub mod tutor;
pub type Result<T> = std::result::Result<T, &'static str>;
pub struct Store(Mutex<Connection>);
const DB: &str = "DATABASE";
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Course {
    id: String,
    title: String,
    credits: f64,
    weights: std::collections::BTreeMap<String, f64>,
    assignments: Vec<Assignment>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Assignment {
    id: String,
    title: String,
    category: String,
    #[serde(deserialize_with = "Option::deserialize")]
    due: Option<i64>,
    possible: f64,
    status: String,
    #[serde(
        default,
        deserialize_with = "earned_points",
        skip_serializing_if = "Option::is_none"
    )]
    earned: Option<f64>,
}
fn earned_points<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<f64>, D::Error> {
    f64::deserialize(d).map(Some)
}
impl Course {
    fn valid(&self) -> bool {
        let mut ids = std::collections::HashSet::new();
        !self.id.trim().is_empty()
            && self.credits > 0.
            && self.weights.values().all(|w| *w > 0.)
            && self.assignments.iter().all(|a| {
                !a.id.trim().is_empty()
                    && a.due
                        .is_none_or(|d| d.unsigned_abs() <= 9_007_199_254_740_991)
                    && ids.insert(&a.id)
                    && self.weights.contains_key(&a.category)
                    && (if a.status == "bonus" {
                        a.possible == 0.
                    } else {
                        a.possible > 0.
                    })
                    && match a.status.as_str() {
                        "missing" | "pending" | "submitted" => a.earned.is_none(),
                        "bonus" | "graded" => a.earned.is_some_and(|e| e >= 0.),
                        _ => false,
                    }
            })
    }
}
#[derive(Serialize, Debug, PartialEq)]
pub struct Usage {
    tokens: i64,
    micros: i64,
    unconfirmed: i64,
}
#[derive(Serialize)]
pub struct Pending {
    id: i64,
    created: i64,
    provider: String,
    model: String,
    micros: i64,
}
#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Settings {
    pub limit_micros: i64,
    pub micros_per_token: i64,
}

impl Store {
    pub fn delete_course(&self, id: &str) -> Result<bool> {
        self.0
            .lock()
            .map_err(|_| DB)?
            .execute("DELETE FROM courses WHERE id=?", [id])
            .map(|n| n > 0)
            .map_err(|_| DB)
    }
    pub fn settings(&self, route: &tutor::Route, model: &str) -> Result<Settings> {
        let key = route.identity()?;
        let db = self.0.lock().map_err(|_| DB)?;
        let limit_micros = db
            .query_row("SELECT limit_micros FROM budget WHERE id=1", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(|_| DB)?
            .unwrap_or(0);
        let micros_per_token = db
            .query_row(
                "SELECT rate FROM rates WHERE route=? AND model=?",
                params![key, model],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| DB)?
            .unwrap_or(0);
        Ok(Settings {
            limit_micros,
            micros_per_token,
        })
    }
    pub fn save_settings(&self, route: &tutor::Route, model: &str, s: Settings) -> Result<()> {
        let key = route.identity()?;
        if model.trim().is_empty()
            || model.len() > 128
            || !(0..=9_007_199_254_740_991).contains(&s.limit_micros)
            || !(0..=1000000).contains(&s.micros_per_token)
            || (s.micros_per_token == 0 && !route.local())
        {
            return Err("INVALID_SETTINGS");
        }
        let mut db = self.0.lock().map_err(|_| DB)?;
        let tx = db.transaction().map_err(|_| DB)?;
        tx.execute(
            "INSERT OR REPLACE INTO budget VALUES(1,?)",
            [s.limit_micros],
        )
        .map_err(|_| DB)?;
        tx.execute(
            "INSERT OR REPLACE INTO rates VALUES(?,?,?)",
            params![key, model, s.micros_per_token],
        )
        .map_err(|_| DB)?;
        tx.commit().map_err(|_| DB)
    }
    pub fn pending(&self) -> Result<Vec<Pending>> {
        let db = self.0.lock().map_err(|_| DB)?;
        let mut stmt=db.prepare("SELECT id,created,provider,model,micros FROM usage WHERE tokens IS NULL AND created<=unixepoch()-120").map_err(|_|DB)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Pending {
                    id: r.get(0)?,
                    created: r.get(1)?,
                    provider: r.get(2)?,
                    model: r.get(3)?,
                    micros: r.get(4)?,
                })
            })
            .map_err(|_| DB)?;
        rows.collect::<rusqlite::Result<_>>().map_err(|_| DB)
    }
    pub fn release_unbilled(&self, id: i64) -> Result<bool> {
        self.0.lock().map_err(|_|DB)?.execute("UPDATE usage SET tokens=0,micros=0 WHERE id=? AND tokens IS NULL AND created<=unixepoch()-120",[id]).map(|n|n==1).map_err(|_|DB)
    }

    pub fn open(mut conn: Connection) -> rusqlite::Result<Self> {
        conn.pragma_update(None, "foreign_keys", true)?;
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let version = tx.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?;
        if !(0..=3).contains(&version) {
            return Err(rusqlite::Error::InvalidQuery);
        }
        if version < 2 {
            tx.execute_batch(include_str!("../schema.sql"))?;
        }
        if version < 3 {
            tx.execute_batch(include_str!("../migration-v3.sql"))?;
        }
        tx.commit()?;
        Ok(Self(Mutex::new(conn)))
    }
    pub fn save(&self, courses: Vec<Course>) -> Result<()> {
        let mut db = self.0.lock().map_err(|_| DB)?;
        let tx = db.transaction().map_err(|_| DB)?;
        Self::upsert(&tx, &courses)?;
        tx.commit().map_err(|_| DB)
    }
    fn upsert(tx: &rusqlite::Transaction<'_>, courses: &[Course]) -> Result<()> {
        let mut ids = std::collections::HashSet::new();
        for c in courses {
            if !c.valid() || !ids.insert(c.id.clone()) {
                return Err("INVALID_COURSE");
            }
            tx.execute(
                "INSERT INTO courses(id,snapshot) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot",
                params![c.id, serde_json::to_string(c).map_err(|_| DB)?],
            )
            .map_err(|_| DB)?;
        }
        Ok(())
    }
    pub fn courses(&self) -> Result<Vec<Course>> {
        let db = self.0.lock().map_err(|_| DB)?;
        let mut stmt = db
            .prepare("SELECT snapshot FROM courses ORDER BY id")
            .map_err(|_| DB)?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|_| DB)?;
        rows.map(|v| serde_json::from_str(&v.map_err(|_| DB)?).map_err(|_| DB))
            .collect()
    }
    pub fn usage(&self) -> Result<Usage> {
        let db = self.0.lock().map_err(|_| DB)?;
        db.query_row(
            "SELECT coalesce(sum(tokens),0), coalesce(sum(micros),0),
                    count(*)-count(tokens) FROM usage",
            [],
            |row| {
                Ok(Usage {
                    tokens: row.get(0)?,
                    micros: row.get(1)?,
                    unconfirmed: row.get(2)?,
                })
            },
        )
        .map_err(|_| DB)
    }

    fn reserve(&self, provider: &str, model: &str, cost: i64, limit: i64) -> Result<i64> {
        let db = self.0.lock().map_err(|_| DB)?;
        // Check and reserve in a single SQLite statement, including across processes.
        let n = db
            .execute(
                "INSERT INTO usage(provider,model,micros)
             SELECT ?1,?2,?3 WHERE ?3=0 OR
             (SELECT coalesce(sum(micros),0) FROM usage)<=min(?4,coalesce((SELECT limit_micros-?3 FROM budget),?4))",
                params![
                    provider,
                    model,
                    cost,
                    limit.checked_sub(cost).ok_or("INVALID_SETTINGS")?
                ],
            )
            .map_err(|_| DB)?;
        if n == 0 {
            return Err("BUDGET_EXCEEDED");
        }
        Ok(db.last_insert_rowid())
    }
    fn settle(&self, id: i64, tokens: i64, cost: i64) -> Result<()> {
        self.0
            .lock()
            .map_err(|_| DB)?
            .execute(
                "UPDATE usage SET tokens=?,micros=? WHERE id=?",
                params![tokens, cost, id],
            )
            .map_err(|_| DB)?;
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn upgrade_and_reopen() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE courses(id TEXT PRIMARY KEY,snapshot TEXT NOT NULL); PRAGMA user_version=1;").unwrap();
        let db = Store::open(conn).unwrap();
        let route =
            serde_json::from_str(r#"{"provider":"custom","endpoint":"https://example.org/chat"}"#)
                .unwrap();
        db.save_settings(
            &route,
            "model",
            Settings {
                limit_micros: 123,
                micros_per_token: 4,
            },
        )
        .unwrap();
        let reopened = Store::open(db.0.into_inner().unwrap()).unwrap();
        assert_eq!(
            reopened.settings(&route, "model").unwrap(),
            Settings {
                limit_micros: 123,
                micros_per_token: 4
            }
        );
        let conn = reopened.0.into_inner().unwrap();
        conn.execute_batch("PRAGMA user_version=4").unwrap();
        assert!(Store::open(conn).is_err());
    }
    #[test]
    fn atomic_budget() {
        let db = Store::open(Connection::open_in_memory().unwrap()).unwrap();
        let id = db.reserve("a", "m", 50, 50).unwrap();
        assert!(db.reserve("a", "m", 1, 50).is_err());
        db.settle(id, 3, 20).unwrap();
        let free = db.reserve("ollama", "m", 0, 0).unwrap();
        db.settle(free, 1, 0).unwrap();
        assert_eq!(
            db.usage().unwrap(),
            Usage {
                tokens: 4,
                micros: 20,
                unconfirmed: 0
            }
        );
    }
    #[test]
    fn rollback() {
        let db = Store::open(Connection::open_in_memory().unwrap()).unwrap();
        let course = |credits| Course {
            id: "m".into(),
            title: "Math".into(),
            credits,
            weights: Default::default(),
            assignments: vec![],
        };
        assert!(db.save(vec![course(1.), course(-1.)]).is_err());
        assert!(db.courses().unwrap().is_empty());
        db.save(vec![course(1.)]).unwrap();
        assert_eq!(db.courses().unwrap()[0].id, "m");
        assert!(db.delete_course("m").unwrap());
        assert!(!db.delete_course("m").unwrap());
    }
    #[test]
    fn settings_and_reconciliation() {
        let db = Store::open(Connection::open_in_memory().unwrap()).unwrap();
        let route = serde_json::from_str(r#"{"provider":"openai"}"#).unwrap();
        db.save_settings(
            &route,
            "model",
            Settings {
                limit_micros: 100,
                micros_per_token: 3,
            },
        )
        .unwrap();
        assert_eq!(db.settings(&route, "model").unwrap().micros_per_token, 3);
        assert_eq!(db.settings(&route, "other").unwrap().micros_per_token, 0);
        assert!(db.reserve("p", "m", 101, 999).is_err());
        let id = db.reserve("p", "m", 100, 100).unwrap();
        assert!(!db.release_unbilled(id).unwrap());
        db.0.lock()
            .unwrap()
            .execute("UPDATE usage SET created=0", [])
            .unwrap();
        assert_eq!(db.pending().unwrap().len(), 1);
        assert!(db.release_unbilled(id).unwrap());
        assert_eq!(db.usage().unwrap().micros, 0);
        assert!(!db.release_unbilled(id).unwrap());
    }
    #[test]
    fn bonus_requires_zero() {
        let mut c:Course=serde_json::from_str(r#"{"id":"m","title":"M","credits":1,"weights":{"x":1},"assignments":[{"id":"q","title":"Q","category":"x","due":null,"status":"bonus","earned":1,"possible":1}]}"#).unwrap();
        assert!(!c.valid());
        c.assignments[0].possible = 0.;
        assert!(c.valid());
    }
}
