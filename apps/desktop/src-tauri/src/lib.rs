// Pré-âmbito das comandos Tauri expostos ao frontend.
// A lógica de negócio vive em @ghost/domain (TS) e no ai-gateway (Fase 3).
// Estes comandos são o IPC de superfície da aplicação desktop.

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Olá, {}! Bem-vindo ao Ghost Profile LinkedIn.", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::new().build())
        .invoke_handler(tauri::generate_handler![greet])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}