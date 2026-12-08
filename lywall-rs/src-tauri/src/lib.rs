// LY(wall) 2 — programa principal (Rust + Tauri).
mod account;
mod config;
mod diag;
mod keep;
mod migrate;
mod proxy;
mod store;
mod util;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

use config::ConfigState;
use proxy::{ext_of, ProxyManager, ProxyResult, IMG_EXT, VIDEO_EXT};
use util::log;

struct Proxies(Arc<ProxyManager>);

#[derive(Serialize)]
struct AppInfo {
    version: String,
    data_dir: String,
    ffmpeg: bool,
}

#[tauri::command]
fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        data_dir: util::data_dir().to_string_lossy().into(),
        ffmpeg: proxy::ffmpeg_bin().is_some(),
    }
}

/// Texto do relatório de diagnóstico (já sem caminhos, e-mails e chaves).
#[tauri::command]
fn diag_report(app: AppHandle) -> String {
    diag::report(&app.package_info().version.to_string(), proxy::ffmpeg_bin().is_some())
}

#[tauri::command]
fn log_line(msg: String) {
    log(&msg.chars().take(500).collect::<String>());
}

#[tauri::command]
fn cfg_get(state: State<'_, ConfigState>) -> Option<Value> {
    state.0.lock().unwrap().clone()
}

#[tauri::command]
async fn cfg_refresh(app: AppHandle, state: State<'_, ConfigState>) -> Result<Option<Value>, ()> {
    Ok(config::refresh(&app, &state).await)
}

#[tauri::command]
fn store_get(key: String) -> Result<Option<Value>, String> {
    store::get(&key)
}

#[tauri::command]
fn store_set(key: String, value: Value) -> Result<(), String> {
    store::set(&key, &value)
}

#[derive(Deserialize)]
struct ProxyArgs {
    id: String,
    path: String,
    height: u32,
}

#[tauri::command]
async fn proxy_start(app: AppHandle, p: State<'_, Proxies>, a: ProxyArgs) -> Result<ProxyResult, ()> {
    if !Path::new(&a.path).is_absolute() || !VIDEO_EXT.contains(&ext_of(&a.path).as_str()) {
        return Ok(ProxyResult { error: Some("Arquivo inválido.".into()), ..Default::default() });
    }
    // 0 = cópia compatível (vídeo que o WebView2 não toca, como HEVC)
    if a.height != 0 && !(144..=2160).contains(&a.height) {
        return Ok(ProxyResult { error: Some("Qualidade inválida.".into()), ..Default::default() });
    }
    let m = p.0.clone();
    let id = a.id.clone();
    Ok(m.start_video(a.id, a.path, a.height, move |pct| {
        let _ = app.emit("proxy:progress", serde_json::json!({ "id": id, "pct": pct }));
    })
    .await)
}

/// Vídeo que o WebView2 não toca: converte e entrega em pedaços pelo canal enquanto converte.
#[tauri::command]
async fn video_live(
    p: State<'_, Proxies>,
    id: String,
    path: String,
    on: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
) -> Result<ProxyResult, ()> {
    use tauri::ipc::InvokeResponseBody as Body;
    if !Path::new(&path).is_absolute() || !VIDEO_EXT.contains(&ext_of(&path).as_str()) {
        return Ok(ProxyResult { error: Some("Arquivo inválido.".into()), ..Default::default() });
    }
    let on2 = on.clone();
    let m = p.0.clone();
    Ok(m.live_video(
        id,
        path,
        move |audio| { let _ = on.send(Body::Json(format!("{{\"audio\":{audio}}}"))); },
        move |b| { let _ = on2.send(Body::Raw(b)); },
    )
    .await)
}

#[tauri::command]
fn proxy_cancel(p: State<'_, Proxies>, id: String) -> bool {
    p.0.cancel(&id)
}

#[tauri::command]
async fn img_shrink(p: State<'_, Proxies>, path: String, width: u32) -> Result<ProxyResult, ()> {
    if !Path::new(&path).is_absolute() || !IMG_EXT.contains(&ext_of(&path).as_str()) {
        return Ok(ProxyResult { error: Some("Arquivo inválido.".into()), ..Default::default() });
    }
    if !(64..=8192).contains(&width) {
        return Ok(ProxyResult { error: Some("Tamanho inválido.".into()), ..Default::default() });
    }
    let name = Path::new(&path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let r = p.0.shrink_image(path, width).await;
    log(&format!("imagem: {} -> {} px {}", name, width, if r.ok { if r.cached { "(cache)" } else { "ok" } } else { "falhou" }));
    Ok(r)
}

#[derive(Serialize, Clone)]
struct MediaFile {
    path: String,
    name: String,
    size: u64,
    kind: &'static str,
}

fn kind_of(p: &str) -> Option<&'static str> {
    let e = ext_of(p);
    if e == "gif" {
        Some("gif")
    } else if VIDEO_EXT.contains(&e.as_str()) {
        Some("video")
    } else if IMG_EXT.contains(&e.as_str()) {
        Some("image")
    } else {
        None
    }
}

fn walk(p: &Path, depth: u32, out: &mut Vec<MediaFile>) {
    if out.len() >= 500 {
        return;
    }
    if p.is_dir() {
        if depth == 0 {
            return;
        }
        if let Ok(rd) = std::fs::read_dir(p) {
            let mut v: Vec<_> = rd.flatten().map(|e| e.path()).collect();
            v.sort();
            for c in v {
                walk(&c, depth - 1, out);
            }
        }
    } else if let Some(k) = kind_of(&p.to_string_lossy()) {
        out.push(MediaFile {
            path: p.to_string_lossy().into(),
            name: p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
            size: std::fs::metadata(p).map(|m| m.len()).unwrap_or(0),
            kind: k,
        });
    }
}

/// Recebe caminhos soltos/escolhidos e devolve só as mídias (entra em pastas até 3 níveis).
#[tauri::command]
fn media_expand(paths: Vec<String>) -> Vec<MediaFile> {
    let mut out = vec![];
    for p in paths {
        walk(Path::new(&p), 3, &mut out);
    }
    out
}

/// Procura numa pasta (e subpastas) arquivos com estes nomes. Usado para completar presets.
#[tauri::command]
fn find_in_folder(dir: String, names: Vec<String>) -> std::collections::HashMap<String, String> {
    let mut all = vec![];
    walk(Path::new(&dir), 4, &mut all);
    let mut map = std::collections::HashMap::new();
    for f in all {
        if names.iter().any(|n| n.eq_ignore_ascii_case(&f.name)) && !map.contains_key(&f.name.to_lowercase()) {
            map.insert(f.name.to_lowercase(), f.path);
        }
    }
    map
}

/// Confere quais caminhos ainda existem (presets podem apontar para arquivos movidos).
#[tauri::command]
fn paths_exist(paths: Vec<String>) -> Vec<bool> {
    paths.iter().map(|p| Path::new(p).is_file()).collect()
}

/// Sala: tamanho de um arquivo de mídia (para enviar por pedaços).
#[tauri::command]
fn media_size(path: String) -> Result<u64, String> {
    if !util::media_path_ok(&path) {
        return Err("Arquivo inválido.".into());
    }
    std::fs::metadata(&path).map(|m| m.len()).map_err(|_| "Arquivo não encontrado.".into())
}

/// Sala: lê um pedaço de um arquivo de mídia direto do disco (bytes crus, sem passar pela tela inteira).
#[tauri::command]
fn media_chunk(path: String, offset: u64, len: u32) -> Result<tauri::ipc::Response, String> {
    use std::io::{Read, Seek, SeekFrom};
    if !util::media_path_ok(&path) || len == 0 || len > 4 * 1024 * 1024 {
        return Err("Pedido inválido.".into());
    }
    let mut f = std::fs::File::open(&path).map_err(|_| "Arquivo não encontrado.".to_string())?;
    f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(len as usize);
    f.take(len as u64).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(buf))
}

/// Preset em conjunto: copia o original para a pasta de cópias (fora da thread da tela).
#[tauri::command]
async fn keep_copy(src: String, preset: String, owner: String, name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || keep::copy(&src, &preset, &owner, &name))
        .await
        .map_err(|e| e.to_string())?
}

/// Preset em conjunto: grava um pedaço de arquivo recebido pela sala. Corpo = bytes crus;
/// cabeçalhos ly-preset/ly-owner/ly-name (codificados com encodeURIComponent), ly-offset, ly-last.
#[tauri::command]
fn keep_write(request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else { return Err("Corpo inválido.".into()) };
    let h = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(keep::pct_decode).unwrap_or_default();
    let offset: u64 = h("ly-offset").parse().map_err(|_| "offset inválido".to_string())?;
    if data.len() > 8 * 1024 * 1024 {
        return Err("Pedaço grande demais.".into());
    }
    keep::write(&h("ly-preset"), &h("ly-owner"), &h("ly-name"), offset, data, h("ly-last") == "1")
}

#[tauri::command]
fn keep_delete(paths: Vec<String>) -> usize {
    keep::delete(&paths)
}

#[tauri::command]
fn import_old() -> Result<Value, String> {
    migrate::import_old()
}

fn json_path_ok(path: &str) -> bool {
    Path::new(path).is_absolute() && ext_of(path) == "json"
}

/// Lê um .json escolhido pelo usuário (importar presets). Limite de 20 MB.
#[tauri::command]
fn read_json_file(path: String) -> Result<String, String> {
    if !json_path_ok(&path) {
        return Err("Arquivo inválido.".into());
    }
    let m = std::fs::metadata(&path).map_err(|_| "Arquivo não encontrado.".to_string())?;
    if m.len() > 20 * 1024 * 1024 {
        return Err("Arquivo grande demais.".into());
    }
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// Grava um .json no lugar escolhido pelo usuário (exportar presets).
#[tauri::command]
fn write_json_file(path: String, text: String) -> Result<(), String> {
    if !json_path_ok(&path) {
        return Err("Arquivo inválido.".into());
    }
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

/* ---------- conta online (o token nunca sai do Rust) ---------- */
#[tauri::command]
async fn account_connect(st: State<'_, account::AccountState>) -> Result<account::AccountStatus, String> {
    account::connect(&st).await
}

#[tauri::command]
fn account_cancel(st: State<'_, account::AccountState>) {
    account::cancel(&st)
}

#[tauri::command]
fn account_reopen(st: State<'_, account::AccountState>) -> Result<(), String> {
    account::reopen(&st)
}

#[tauri::command]
async fn account_profile() -> Result<account::AccountStatus, ()> {
    Ok(account::profile().await)
}

#[tauri::command]
async fn account_disconnect() -> Result<(), ()> {
    account::disconnect().await;
    Ok(())
}

#[tauri::command]
fn account_open_site() -> Result<(), String> {
    account::open_browser(account::SITE)
}

#[tauri::command]
async fn room_call(name: String, body: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    account::room_call(&name, body.unwrap_or_else(|| serde_json::json!({}))).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Modo "segunda instância" (só em modo dev, `npm run app2`): outra pasta de dados, outra conta,
    // sem a trava de cópia única. Serve para testar a sala com 2 janelas no mesmo PC.
    let instancia = util::test_instance(cfg!(debug_assertions), std::env::var("LY_INSTANCE").ok());
    if let Some(n) = &instancia {
        if let Ok(base) = std::env::var("APPDATA") {
            let dir = std::path::PathBuf::from(base).join(format!("LY(wall)-teste{n}"));
            if std::env::var_os("LY_DATA_DIR").is_none() {
                std::env::set_var("LY_DATA_DIR", &dir);
            }
            // o WebView2 também precisa de pasta própria (armazenamento local da tela)
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", dir.join("webview"));
        }
    }
    let mut b = tauri::Builder::default();
    if instancia.is_none() {
        b = b.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }));
    }
    let titulo = instancia.as_ref().map(|n| format!("LY(wall) · teste {n}"));
    b.plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let base = app.path().data_dir().unwrap_or_else(|_| std::env::temp_dir());
            let dir = util::init_data_dir(base);
            log(&format!("abrindo LY(wall) {}", app.package_info().version));
            // pânico em qualquer thread do Rust fica registrado (o relatório já tira caminhos)
            let padrao = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                let onde = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
                let msg = info.payload().downcast_ref::<&str>().map(|s| s.to_string())
                    .or_else(|| info.payload().downcast_ref::<String>().cloned()).unwrap_or_default();
                log(&format!("PÂNICO no programa: {} @ {}", msg.chars().take(200).collect::<String>(), onde));
                padrao(info);
            }));
            if let Some(t) = &titulo {
                log(&format!("modo segunda instância: {}", dir.display()));
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.set_title(t);
                }
            }
            app.manage(ConfigState(std::sync::Mutex::new(config::load_cache())));
            app.manage(account::AccountState::default());
            app.manage(Proxies(Arc::new(ProxyManager::new(dir.join("proxies")))));

            // configuração remota: ao abrir e a cada configCheckMin (padrão 30 min)
            let h = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let st = h.state::<ConfigState>();
                config::refresh(&h, &st).await;
                let mut last = std::time::Instant::now();
                loop {
                    tokio::time::sleep(Duration::from_secs(60)).await;
                    let every = config::number(&st, "configCheckMin", 30.0).clamp(1.0, 1440.0);
                    if last.elapsed().as_secs_f64() >= every * 60.0 {
                        last = std::time::Instant::now();
                        config::refresh(&h, &st).await;
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::Destroyed = e {
                w.app_handle().state::<Proxies>().0.cancel_all();
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info, diag_report, log_line, cfg_get, cfg_refresh, store_get, store_set, proxy_start, video_live, proxy_cancel, img_shrink,
            media_expand, find_in_folder, paths_exist, import_old, read_json_file, write_json_file,
            account_connect, account_cancel, account_reopen, account_profile, account_disconnect, account_open_site,
            room_call, media_size, media_chunk, keep_copy, keep_write, keep_delete
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o LY(wall)");
}
