use serde::{Deserialize, Serialize};
use std::{env, path::PathBuf, process::Command};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ChatRequest {
    message: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SessionsList {
    sessions: Vec<GatewaySession>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct GatewaySession {
    session_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ChatResponse {
    reply: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    ok: bool,
}

fn shell_quote(input: &str) -> String {
    format!("'{}'", input.replace('\'', "'\\''"))
}

fn resolve_openclaw_path() -> String {
    if let Ok(path) = env::var("ROWBOT_OPENCLAW_BIN") {
        if !path.trim().is_empty() {
            return path;
        }
    }

    if let Ok(home) = env::var("HOME") {
        let mut candidate = PathBuf::from(home);
        candidate.push(".npm-global/bin/openclaw");
        if candidate.exists() {
            return candidate.to_string_lossy().to_string();
        }
    }

    "openclaw".to_string()
}

fn get_main_session_id(openclaw_bin: &str) -> Result<String, String> {
    let command = format!(
        "{} gateway call sessions.list --params '{{}}' --json",
        shell_quote(openclaw_bin)
    );

    let output = Command::new("bash")
        .arg("-lc")
        .arg(command)
        .output()
        .map_err(|error| format!("Gagal mengambil daftar session OpenClaw: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if detail.is_empty() {
            "Tidak bisa membaca daftar session OpenClaw".to_string()
        } else {
            detail
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let parsed: SessionsList = serde_json::from_str(&stdout)
        .map_err(|error| format!("Gagal parsing daftar session OpenClaw: {error}"))?;

    parsed
        .sessions
        .into_iter()
        .next()
        .and_then(|session| session.session_id)
        .ok_or_else(|| "Tidak ada sessionId OpenClaw aktif yang bisa dipakai".to_string())
}

fn run_openclaw_chat(request: ChatRequest) -> Result<ChatResponse, String> {
    let openclaw_bin = resolve_openclaw_path();
    let session_id = get_main_session_id(&openclaw_bin)?;

    let command = format!(
        "timeout 90s {} agent --session-id {} --message {} --timeout 60",
        shell_quote(&openclaw_bin),
        shell_quote(&session_id),
        shell_quote(&request.message)
    );

    let output = Command::new("bash")
        .arg("-lc")
        .arg(command)
        .output()
        .map_err(|error| format!("Gagal menjalankan OpenClaw CLI: {error}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

    if !output.status.success() {
        let detail = if !stderr.is_empty() {
            stderr
        } else if !stdout.trim().is_empty() {
            stdout.trim().to_string()
        } else {
            format!("OpenClaw CLI exit code {} tanpa pesan", output.status)
        };
        return Err(detail);
    }

    let reply = stdout.trim().to_string();
    if reply.is_empty() {
        return Err("OpenClaw tidak mengembalikan balasan".to_string());
    }

    Ok(ChatResponse { reply })
}

fn run_openclaw_health_check() -> Result<HealthResponse, String> {
    let openclaw_bin = resolve_openclaw_path();
    let command = format!("{} gateway call health --json", shell_quote(&openclaw_bin));

    let output = Command::new("bash")
        .arg("-lc")
        .arg(command)
        .output()
        .map_err(|error| format!("Gagal mengecek health OpenClaw: {error}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

    if !output.status.success() {
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(if detail.is_empty() {
            "Health check OpenClaw gagal".to_string()
        } else {
            detail
        });
    }

    let parsed: HealthResponse = serde_json::from_str(&stdout)
        .map_err(|error| format!("Gagal parsing health OpenClaw: {error}"))?;

    Ok(parsed)
}

#[tauri::command]
async fn send_chat(request: ChatRequest) -> Result<ChatResponse, String> {
    tauri::async_runtime::spawn_blocking(move || run_openclaw_chat(request))
        .await
        .map_err(|error| format!("Task backend gagal dijalankan: {error}"))?
}

#[tauri::command]
async fn check_openclaw_health() -> Result<HealthResponse, String> {
    tauri::async_runtime::spawn_blocking(run_openclaw_health_check)
        .await
        .map_err(|error| format!("Task health check gagal dijalankan: {error}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![send_chat, check_openclaw_health])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
