use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
pub mod tutor;
pub type Result<T> = std::result::Result<T, &'static str>;
pub struct Store(Mutex<Connection>);
const DB: &str = "Local database unavailable";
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
    due: Option<i64>,
    possible: f64,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    earned: Option<f64>,
}
impl Course {
    fn valid(&self) -> bool {
        let mut ids = std::collections::HashSet::new();
        !self.id.trim().is_empty()
            && self.credits > 0.
            && self.weights.values().all(|w| *w > 0.)
            && self.assignments.iter().all(|a| {
                !a.id.is_empty()
                    && ids.insert(&a.id)
                    && self.weights.contains_key(&a.category)
                    && (a.possible > 0. || a.status == "bonus" && a.possible == 0.)
                    && match a.status.as_str() {
                        "missing" | "pending" => a.earned.is_none(),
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
impl Store {
    pub fn open(conn: Connection) -> rusqlite::Result<Self> {
        if conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? > 1 {
            return Err(rusqlite::Error::InvalidQuery);
        }
        conn.execute_batch(include_str!("../schema.sql"))?;
        Ok(Self(Mutex::new(conn)))
    }
    pub fn save(&self, courses: Vec<Course>) -> Result<()> {
        let mut db = self.0.lock().map_err(|_| DB)?;
        let tx = db.transaction().map_err(|_| DB)?;
        let mut ids = std::collections::HashSet::new();
        for c in courses {
            if !c.valid() || !ids.insert(c.id.clone()) {
                return Err("Invalid course");
            }
            tx.execute(
                "INSERT OR REPLACE INTO courses VALUES (?,?)",
                params![c.id, serde_json::to_string(&c).map_err(|_| DB)?],
            )
            .map_err(|_| DB)?;
        }
        tx.commit().map_err(|_| DB)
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
             (SELECT coalesce(sum(micros),0) FROM usage)<=?4",
                params![
                    provider,
                    model,
                    cost,
                    limit.checked_sub(cost).ok_or("Invalid limit")?
                ],
            )
            .map_err(|_| DB)?;
        if n == 0 {
            return Err("Budget exceeded");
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
    }
}
