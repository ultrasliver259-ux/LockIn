#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use lockin::chatgpt::{
    ChatGpt, Model as ChatGptModel, PlanRequest, Status as ChatGptStatus, StreamDiagnostic,
};
use lockin::imports::{Attendance, Metadata, Provenance};
use lockin::{
    tutor::{self, Request, Route},
    Course, Pending, Result, Settings, Store, Usage,
};
use tauri::{Manager, State};
#[tauri::command]
async fn list_courses(db: State<'_, Store>) -> Result<Vec<Course>> {
    db.courses()
}
#[tauri::command]
async fn save_courses(db: State<'_, Store>, courses: Vec<Course>) -> Result<()> {
    db.save(courses)
}
#[tauri::command]
async fn usage(db: State<'_, Store>) -> Result<Usage> {
    db.usage()
}
#[tauri::command]
async fn set_key(route: Route, key: Option<String>) -> Result<()> {
    route.set_key(key)
}
#[tauri::command]
async fn ask(db: State<'_, Store>, request: Request) -> Result<String> {
    tutor::ask(db.inner(), request).await
}
#[tauri::command]
async fn delete_course(db: State<'_, Store>, id: String) -> Result<bool> {
    db.delete_course(&id)
}
#[tauri::command]
async fn has_key(route: Route) -> Result<bool> {
    route.has_key()
}
#[tauri::command]
async fn settings(db: State<'_, Store>, route: Route, model: String) -> Result<Settings> {
    db.settings(&route, &model)
}
#[tauri::command]
async fn save_settings(
    db: State<'_, Store>,
    route: Route,
    model: String,
    settings: Settings,
) -> Result<()> {
    db.save_settings(&route, &model, settings)
}
#[tauri::command]
async fn pending(db: State<'_, Store>) -> Result<Vec<Pending>> {
    db.pending()
}
#[tauri::command]
async fn release_unbilled(db: State<'_, Store>, id: i64) -> Result<bool> {
    db.release_unbilled(id)
}
#[tauri::command]
async fn save_import(
    db: State<'_, Store>,
    courses: Vec<Course>,
    attendance: Vec<Attendance>,
    provenance: Provenance,
) -> Result<()> {
    db.save_import(courses, attendance, provenance)
}
#[tauri::command]
async fn import_metadata(db: State<'_, Store>, source: String) -> Result<Metadata> {
    db.import_metadata(&source)
}
#[tauri::command]
async fn replace_source(
    db: State<'_, Store>,
    source: String,
    courses: Vec<Course>,
    attendance: Option<Vec<Attendance>>,
    provenance: Option<Provenance>,
) -> Result<()> {
    db.replace_source(&source, courses, attendance.unwrap_or_default(), provenance)
}
#[tauri::command]
async fn chatgpt_connect(
    chatgpt: State<'_, ChatGpt>,
    eligible_and_consented: bool,
) -> Result<ChatGptStatus> {
    chatgpt.connect(eligible_and_consented).await
}
#[tauri::command]
async fn chatgpt_cancel_connect(chatgpt: State<'_, ChatGpt>) -> Result<bool> {
    Ok(chatgpt.cancel_connect().await)
}
#[tauri::command]
async fn chatgpt_status(chatgpt: State<'_, ChatGpt>) -> Result<ChatGptStatus> {
    chatgpt.status().await
}
#[tauri::command]
async fn chatgpt_disconnect(
    chatgpt: State<'_, ChatGpt>,
    clear_corrupt_registration: Option<bool>,
) -> Result<bool> {
    chatgpt
        .disconnect(clear_corrupt_registration.unwrap_or(false))
        .await
}
#[tauri::command]
async fn chatgpt_models(chatgpt: State<'_, ChatGpt>) -> Result<Vec<ChatGptModel>> {
    chatgpt.models().await
}
#[tauri::command]
async fn chatgpt_ask(
    chatgpt: State<'_, ChatGpt>,
    db: State<'_, Store>,
    request: PlanRequest,
    on_text: tauri::ipc::Channel<String>,
) -> Result<()> {
    chatgpt
        .ask(db.inner(), request, |delta| {
            on_text.send(delta).map_err(|_| "ABORTED")
        })
        .await
}
#[tauri::command]
async fn chatgpt_diagnostic(chatgpt: State<'_, ChatGpt>) -> Result<Option<StreamDiagnostic>> {
    Ok(chatgpt.last_diagnostic())
}
fn trusted_labels(window: &str, webview: &str) -> bool {
    window == "main" && webview == "main"
}
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(ChatGpt::new(dir.join("chatgpt-session.lock")));
            app.manage(Store::open(rusqlite::Connection::open(
                dir.join("lockin.sqlite"),
            )?)?);
            Ok(())
        })
        .invoke_handler({
            let dispatch: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
                list_courses,
                save_courses,
                usage,
                set_key,
                ask,
                delete_course,
                has_key,
                settings,
                save_settings,
                pending,
                release_unbilled,
                save_import,
                import_metadata,
                replace_source,
                chatgpt_connect,
                chatgpt_cancel_connect,
                chatgpt_status,
                chatgpt_disconnect,
                chatgpt_models,
                chatgpt_ask,
                chatgpt_diagnostic
            ];
            move |invoke: tauri::ipc::Invoke<tauri::Wry>| {
                let view = invoke.message.webview_ref();
                if !trusted_labels(view.window().label(), view.label()) {
                    invoke.resolver.reject("ACCESS_DENIED");
                    return true;
                }
                dispatch(invoke)
            }
        })
        .run(tauri::generate_context!())
        .expect("Could not start LockIn");
}

#[test]
fn only_main_pair_is_trusted() {
    assert!(trusted_labels("main", "main"));
    assert!(!trusted_labels("main", "school"));
    assert!(!trusted_labels("school", "main"));
    assert!(!trusted_labels("auth", "auth"));
}
