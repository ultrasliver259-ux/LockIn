#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use lockin::{
    tutor::{self, Request, Route},
    Course, Result, Store, Usage,
};
use tauri::{Manager, State};
#[tauri::command]
fn list_courses(db: State<'_, Store>) -> Result<Vec<Course>> {
    db.courses()
}
#[tauri::command]
fn save_courses(db: State<'_, Store>, courses: Vec<Course>) -> Result<()> {
    db.save(courses)
}
#[tauri::command]
fn usage(db: State<'_, Store>) -> Result<Usage> {
    db.usage()
}
#[tauri::command]
fn set_key(route: Route, key: Option<String>) -> Result<()> {
    route.set_key(key)
}
#[tauri::command]
async fn ask(db: State<'_, Store>, request: Request) -> Result<String> {
    tutor::ask(db.inner(), request).await
}
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Store::open(rusqlite::Connection::open(
                dir.join("lockin.sqlite"),
            )?)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_courses,
            save_courses,
            usage,
            set_key,
            ask
        ])
        .run(tauri::generate_context!())
        .expect("Could not start LockIn");
}
