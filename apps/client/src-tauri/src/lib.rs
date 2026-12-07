use std::fs;
use std::path::{Path, PathBuf};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};

mod e2ee;

const DEFAULT_SERVER_URL: &str = "https://buddy-base.de";
const SERVER_URL_FILE: &str = "server-url.txt";

fn read_trimmed_file(path: &Path) -> Option<String> {
    fs::read_to_string(path)
        .ok()
        .map(|value| value.trim().trim_end_matches('/').to_string())
        .filter(|value| !value.is_empty())
}

fn app_data_server_file(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join(SERVER_URL_FILE))
}

fn installed_server_file(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().resource_dir().ok().map(|dir| dir.join(SERVER_URL_FILE))
}

fn executable_server_file(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().executable_dir().ok().map(|dir| dir.join(SERVER_URL_FILE))
}

fn read_server_url(app: &tauri::AppHandle) -> Option<String> {
    if let Some(path) = app_data_server_file(app) {
        if let Some(value) = read_trimmed_file(&path) {
            return Some(value);
        }
    }

    if let Some(path) = installed_server_file(app) {
        if let Some(value) = read_trimmed_file(&path) {
            return Some(value);
        }
    }

    if let Some(path) = executable_server_file(app) {
        if let Some(value) = read_trimmed_file(&path) {
            return Some(value);
        }
    }

    None
}

fn clean_server_url(url: &str) -> String {
    let cleaned = url.trim().trim_end_matches('/').to_string();
    if cleaned.is_empty() {
        DEFAULT_SERVER_URL.to_string()
    } else {
        cleaned
    }
}

#[tauri::command]
fn get_server_url(app: tauri::AppHandle) -> String {
    read_server_url(&app).unwrap_or_else(|| DEFAULT_SERVER_URL.to_string())
}

#[derive(serde::Serialize)]
struct ForegroundApp {
    exe: String,
    title: String,
}

/**
 * Liefert die ausführbare Datei und den Fenstertitel des Vordergrundfensters.
 * Der Titel wird ausschließlich lokal zum Zuordnen bekannter Spiele genutzt
 * und niemals gespeichert oder an den Server übertragen.
 */
#[cfg(target_os = "windows")]
#[tauri::command]
fn foreground_process() -> Option<ForegroundApp> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return None;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut path_buf = [0u16; 1024];
        let mut path_len = path_buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, path_buf.as_mut_ptr(), &mut path_len);
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&path_buf[..path_len as usize]);
        let exe = path
            .rsplit(|c| c == '\\' || c == '/')
            .next()
            .unwrap_or(&path)
            .to_ascii_lowercase();

        let title_len = GetWindowTextLengthW(hwnd);
        let mut title_buf = vec![0u16; title_len.max(0) as usize + 1];
        let copied = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        let title = String::from_utf16_lossy(&title_buf[..copied.max(0) as usize]);

        Some(ForegroundApp { exe, title })
    }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn foreground_process() -> Option<ForegroundApp> {
    None
}

#[tauri::command]
fn set_server_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let cleaned = clean_server_url(&url);
    let Some(path) = app_data_server_file(&app) else {
        return Err("Kein App-Datenverzeichnis verfügbar.".to_string());
    };

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    fs::write(path, cleaned).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_server_url,
            set_server_url,
            foreground_process,
            e2ee::e2ee_init,
            e2ee::e2ee_set_account,
            e2ee::e2ee_status,
            e2ee::e2ee_replenish_prekeys,
            e2ee::e2ee_encrypt_dm,
            e2ee::e2ee_decrypt_dm,
            e2ee::e2ee_decrypt_control,
            e2ee::e2ee_has_session,
            e2ee::e2ee_reset_session,
            e2ee::e2ee_group_distribute,
            e2ee::e2ee_group_rotate,
            e2ee::e2ee_group_generation,
            e2ee::e2ee_group_encrypt,
            e2ee::e2ee_group_decrypt,
            e2ee::e2ee_store_message,
            e2ee::e2ee_history,
            e2ee::e2ee_safety_number,
            e2ee::e2ee_own_safety_key,
            e2ee::e2ee_trust_check,
            e2ee::e2ee_trust_accept,
            e2ee::e2ee_fingerprint,
            e2ee::voice::voice_key_create,
            e2ee::voice::voice_key_media,
            e2ee::voice::voice_key_next,
            e2ee::voice::voice_key_distribute,
            e2ee::voice::voice_key_clear,
            e2ee::voice::voice_key_status,
            e2ee::auth::auth_sign_challenge,
            e2ee::auth::auth_store_refresh_token,
            e2ee::auth::auth_load_refresh_token,
            e2ee::auth::auth_clear_refresh_token
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            // E2EE-Keystore liegt im App-Datenverzeichnis; alle Dateien sind DPAPI-verschlüsselt.
            let e2ee_dir = app.path().app_data_dir()?.join("e2ee");
            app.manage(e2ee::E2eeState::new(e2ee::store::Store::new(e2ee_dir)));

            let show = MenuItem::with_id(app, "show", "Fenster anzeigen", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Beenden", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            let mut builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                })
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "quit" => app.exit(0),
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                builder = builder.icon(icon);
            }
            builder.build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten der BuddyBase-App");
}
