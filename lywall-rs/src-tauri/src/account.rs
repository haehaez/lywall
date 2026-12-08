// Vínculo com a conta: autorização no navegador com PKCE, token protegido
// pelo Windows (DPAPI) e perfil só de leitura.
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use crate::util::{log, v2_dir};

// endereços do serviço de conta vêm do ambiente na hora de compilar
pub const SITE: &str = match option_env!("LY_ACCOUNT_SITE") {
    Some(v) => v,
    None => "https://conta.example",
};
const API: &str = match option_env!("LY_ACCOUNT_API") {
    Some(v) => v,
    None => "https://api.conta.example/functions/v1",
};
const CLIENT_ID: &str = "lywall";
const WAIT_SECS: u64 = 180;
const IMG_MAX: usize = 5 * 1024 * 1024;

/// Pedido em andamento: URL para reabrir o navegador e o sinal de cancelar.
#[derive(Default)]
pub struct AccountState {
    pending: Mutex<Option<(String, oneshot::Sender<()>)>>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Badge {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub level: i64,
    /// endereço da imagem da insígnia (opcional)
    #[serde(default)]
    pub icon_url: Option<String>,
    /// imagem já baixada (data:)
    #[serde(default)]
    pub icon: Option<String>,
}

/// Status escolhido na conta; qualquer outro valor vira None (a tela mostra "online").
pub fn clean_status(s: Option<&str>) -> Option<String> {
    s.filter(|v| matches!(*v, "online" | "idle" | "dnd" | "offline")).map(String::from)
}

/// Perfil entregue à interface (imagens já em `data:`). Nunca contém o token.
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct Profile {
    pub username: String,
    pub display_name: Option<String>,
    pub bio: Option<String>,
    /// balão de status ao lado da foto (texto simples, até 190)
    #[serde(default)]
    pub about: Option<String>,
    pub theme_primary: Option<String>,
    pub theme_accent: Option<String>,
    pub created_at: Option<String>,
    #[serde(default)]
    pub badges: Vec<Badge>,
    pub avatar: Option<String>,
    pub banner: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub banner_url: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Serialize, Default)]
pub struct AccountStatus {
    pub connected: bool,
    pub profile: Option<Profile>,
    /// true quando o perfil veio do cache por falta de rede
    pub offline: bool,
}

/* ---------- PKCE ---------- */

fn random_b64(n: usize) -> String {
    let mut b = vec![0u8; n];
    getrandom::getrandom(&mut b).expect("sem fonte de aleatoriedade");
    URL_SAFE_NO_PAD.encode(b)
}

pub fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

pub fn authorize_url(port: u16, state: &str, chal: &str) -> String {
    format!(
        "{SITE}/autorizar?client_id={CLIENT_ID}&redirect_uri=http%3A%2F%2F127.0.0.1%3A{port}%2Fcallback&state={state}&code_challenge={chal}"
    )
}

/* ---------- retorno do navegador ---------- */

#[derive(Debug, PartialEq)]
pub enum Callback {
    Code(String),
    Denied,
    /// outro caminho, state errado ou pedido malformado: ignorar
    Ignore,
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into()
}

/// Lê a primeira linha do pedido HTTP e decide o que fazer.
pub fn parse_callback(req: &str, want_state: &str) -> Callback {
    let line = req.lines().next().unwrap_or("");
    let mut it = line.split(' ');
    if it.next() != Some("GET") {
        return Callback::Ignore;
    }
    let target = it.next().unwrap_or("");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != "/callback" {
        return Callback::Ignore;
    }
    let (mut code, mut state, mut error) = (None, None, None);
    for kv in query.split('&') {
        let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
        let v = pct_decode(v);
        match k {
            "code" => code = Some(v),
            "state" => state = Some(v),
            "error" => error = Some(v),
            _ => {}
        }
    }
    if state.as_deref() != Some(want_state) {
        return Callback::Ignore;
    }
    if error.is_some() {
        return Callback::Denied;
    }
    match code {
        Some(c) if c.len() == 64 && c.chars().all(|c| c.is_ascii_hexdigit()) => Callback::Code(c),
        _ => Callback::Ignore,
    }
}

fn page(msg: &str) -> String {
    let body = format!(
        "<!DOCTYPE html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><title>LY(wall)</title>\
<body style=\"background:#08090b;color:#e8eaed;font:16px 'Segoe UI',sans-serif;display:grid;place-items:center;height:100vh;margin:0\">\
<p>{msg}</p></body></html>"
    );
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{}",
        body.len(),
        body
    )
}

/* ---------- token protegido (DPAPI) ---------- */

fn dir() -> PathBuf {
    v2_dir().join("account")
}
fn token_file() -> PathBuf {
    dir().join("token.bin")
}
fn profile_file() -> PathBuf {
    dir().join("profile.json")
}

#[cfg(windows)]
fn dpapi(data: &[u8], protect: bool) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    let inp = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
    let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
    let ok = unsafe {
        if protect {
            CryptProtectData(&inp, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        } else {
            CryptUnprotectData(&inp, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        }
    };
    if ok == 0 || out.pbData.is_null() {
        return None;
    }
    let v = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec() };
    unsafe { LocalFree(out.pbData as _) };
    Some(v)
}

#[cfg(not(windows))]
fn dpapi(_data: &[u8], _protect: bool) -> Option<Vec<u8>> {
    None
}

fn save_token(t: &str) -> Result<(), String> {
    let enc = dpapi(t.as_bytes(), true).ok_or("Não foi possível proteger o acesso no Windows.")?;
    std::fs::create_dir_all(dir()).map_err(|e| e.to_string())?;
    std::fs::write(token_file(), enc).map_err(|e| e.to_string())
}

fn load_token() -> Option<String> {
    let raw = std::fs::read(token_file()).ok()?;
    let t = String::from_utf8(dpapi(&raw, false)?).ok()?;
    (t.len() == 64 && t.chars().all(|c| c.is_ascii_hexdigit())).then_some(t)
}

fn forget() {
    let _ = std::fs::remove_file(token_file());
    let _ = std::fs::remove_file(profile_file());
}

fn load_cached() -> Option<Profile> {
    serde_json::from_slice(&std::fs::read(profile_file()).ok()?).ok()
}

/* ---------- rede ---------- */

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .unwrap_or_default()
}

async fn exchange(code: &str, verifier: &str, redirect: &str) -> Result<String, String> {
    let body = serde_json::json!({ "client_id": CLIENT_ID, "code": code, "code_verifier": verifier, "redirect_uri": redirect });
    let r = client()
        .post(format!("{API}/app-token"))
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|_| "Sem conexão com o serviço.".to_string())?;
    let st = r.status().as_u16();
    let txt = r.text().await.unwrap_or_default();
    match st {
        200 => {
            let v: Value = serde_json::from_str(&txt).map_err(|_| "Resposta inválida do serviço.")?;
            let t = v["token"].as_str().unwrap_or("").to_string();
            if t.len() == 64 && t.chars().all(|c| c.is_ascii_hexdigit()) {
                Ok(t)
            } else {
                Err("Resposta inválida do serviço.".into())
            }
        }
        400 => Err("O pedido expirou ou é inválido.".into()),
        429 => Err("Muitas tentativas. Espere um pouco.".into()),
        _ => Err(format!("O serviço respondeu com erro ({st}).")),
    }
}

async fn fetch_image(url: Option<&str>) -> Option<String> {
    let url = url?;
    if !url.starts_with("https://") {
        return None;
    }
    let r = client().get(url).send().await.ok()?;
    if !r.status().is_success() {
        return None;
    }
    let ct = r.headers().get("content-type")?.to_str().ok()?.split(';').next()?.trim().to_string();
    if !matches!(ct.as_str(), "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/avif") {
        return None;
    }
    let b = r.bytes().await.ok()?;
    (b.len() <= IMG_MAX).then(|| format!("data:{ct};base64,{}", STANDARD.encode(&b)))
}

enum Fetch {
    Ok(Profile),
    Unauthorized,
    Offline,
}

async fn fetch_profile(token: &str, old: Option<&Profile>) -> Fetch {
    let r = match client().get(format!("{API}/app-profile")).bearer_auth(token).send().await {
        Ok(r) => r,
        Err(_) => return Fetch::Offline,
    };
    match r.status().as_u16() {
        200 => {}
        401 => return Fetch::Unauthorized,
        _ => return Fetch::Offline,
    }
    let Ok(v) = serde_json::from_str::<Value>(&r.text().await.unwrap_or_default()) else { return Fetch::Offline };
    let s = |k: &str| v[k].as_str().map(|x| x.to_string());
    let avatar_url = s("avatar_url");
    let banner_url = s("banner_url");
    // reaproveita a imagem se o endereço não mudou
    let old_avatar = old.filter(|o| o.avatar_url == avatar_url).and_then(|o| o.avatar.clone());
    let avatar = match old_avatar {
        Some(a) => Some(a),
        None => fetch_image(avatar_url.as_deref()).await,
    };
    let old_banner = old.filter(|o| o.banner_url == banner_url).and_then(|o| o.banner.clone());
    let banner = match old_banner {
        Some(a) => Some(a),
        None => fetch_image(banner_url.as_deref()).await,
    };
    let mut badges: Vec<Badge> = serde_json::from_value(v["badges"].clone()).unwrap_or_default();
    badges.truncate(24);
    for b in badges.iter_mut() {
        b.icon = None;
        let reuse = old
            .and_then(|o| o.badges.iter().find(|x| x.icon_url.is_some() && x.icon_url == b.icon_url))
            .and_then(|x| x.icon.clone());
        b.icon = match reuse {
            Some(i) => Some(i),
            None => fetch_image(b.icon_url.as_deref()).await,
        };
    }
    Fetch::Ok(Profile {
        username: s("username").unwrap_or_default(),
        display_name: s("display_name"),
        bio: s("bio"),
        about: s("about").map(|a| a.chars().filter(|c| !c.is_control()).take(190).collect()),
        theme_primary: s("theme_primary"),
        theme_accent: s("theme_accent"),
        created_at: s("created_at"),
        badges,
        avatar,
        banner,
        avatar_url,
        banner_url,
        status: clean_status(v["status"].as_str()),
    })
}

/* ---------- comandos ---------- */

pub fn open_browser(url: &str) -> Result<(), String> {
    if !url.starts_with(SITE) || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return Err("Endereço não permitido.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(0x0800_0000)
            .spawn()
            .map(|_| ())
            .map_err(|_| "Não foi possível abrir o navegador.".to_string())
    }
    #[cfg(not(windows))]
    {
        Err("Só no Windows.".into())
    }
}

/// Faz o vínculo inteiro. Devolve o perfil, ou erro em texto ("cancelado" se a pessoa cancelou no app).
pub async fn connect(st: &AccountState) -> Result<AccountStatus, String> {
    let state = random_b64(24);
    let verifier = random_b64(32); // 43 caracteres
    let chal = challenge(&verifier);
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|_| "Não foi possível abrir a porta local.")?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    if port < 1024 {
        return Err("Porta local inválida.".into());
    }
    let redirect = format!("http://127.0.0.1:{port}/callback");
    let url = authorize_url(port, &state, &chal);
    let (tx, mut rx) = oneshot::channel();
    if let Some((_, old)) = st.pending.lock().unwrap().replace((url.clone(), tx)) {
        let _ = old.send(());
    }
    open_browser(&url)?;
    log("conta: aguardando o navegador");

    let deadline = tokio::time::sleep(Duration::from_secs(WAIT_SECS));
    tokio::pin!(deadline);
    let res = loop {
        tokio::select! {
            _ = &mut deadline => break Err("O pedido expirou.".to_string()),
            _ = &mut rx => break Err("cancelado".to_string()),
            acc = listener.accept() => {
                let Ok((mut sock, _)) = acc else { continue };
                let mut buf = vec![0u8; 8192];
                let n = match tokio::time::timeout(Duration::from_secs(5), sock.read(&mut buf)).await {
                    Ok(Ok(n)) => n,
                    _ => continue,
                };
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                match parse_callback(&req, &state) {
                    Callback::Ignore => {
                        let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                    }
                    Callback::Denied => {
                        let _ = sock.write_all(page("Conexão cancelada. Pode fechar esta aba.").as_bytes()).await;
                        break Err("A conexão foi recusada.".to_string());
                    }
                    Callback::Code(c) => {
                        let _ = sock.write_all(page("Pode fechar esta aba e voltar ao LY(wall).").as_bytes()).await;
                        break Ok(c);
                    }
                }
            }
        }
    };
    drop(listener);
    st.pending.lock().unwrap().take();
    let code = res.inspect_err(|e| log(&format!("conta: {e}")))?;
    let token = exchange(&code, &verifier, &redirect).await.inspect_err(|e| log(&format!("conta: troca falhou: {e}")))?;
    save_token(&token)?;
    log("conta: conectada");
    Ok(profile().await)
}

pub fn cancel(st: &AccountState) {
    if let Some((_, tx)) = st.pending.lock().unwrap().take() {
        let _ = tx.send(());
    }
}

pub fn reopen(st: &AccountState) -> Result<(), String> {
    let url = st.pending.lock().unwrap().as_ref().map(|p| p.0.clone()).ok_or("Nenhum pedido em andamento.")?;
    open_browser(&url)
}

pub async fn profile() -> AccountStatus {
    let Some(token) = load_token() else {
        return AccountStatus::default();
    };
    let cached = load_cached();
    match fetch_profile(&token, cached.as_ref()).await {
        Fetch::Ok(p) => {
            let _ = std::fs::create_dir_all(dir());
            if let Ok(j) = serde_json::to_vec(&p) {
                let _ = std::fs::write(profile_file(), j);
            }
            AccountStatus { connected: true, profile: Some(p), offline: false }
        }
        Fetch::Unauthorized => {
            log("conta: desconectada pelo serviço");
            forget();
            AccountStatus::default()
        }
        Fetch::Offline => AccountStatus { connected: true, profile: cached, offline: true },
    }
}

/// Avisa o serviço e apaga o token local mesmo se a chamada falhar.
pub async fn disconnect() {
    if let Some(t) = load_token() {
        let _ = client().post(format!("{API}/app-revoke")).bearer_auth(t).send().await;
    }
    forget();
    log("conta: desconectada pelo LY(wall)");
}

/* ---------- sala de parede ---------- */

/// Chamadas permitidas e se usam GET.
pub fn room_endpoint(name: &str) -> Option<bool> {
    match name {
        "app-friends" | "app-room-invites" => Some(true),
        "app-room-create" | "app-room-invite" | "app-room-answer" | "app-room-close" | "app-room-ticket"
        | "app-ping" | "app-room-turn" | "app-diag-upload" => Some(false),
        _ => None,
    }
}

pub fn room_error(status: u16, body: &str) -> String {
    let code = serde_json::from_str::<Value>(body).ok().and_then(|v| v["error"].as_str().map(String::from)).unwrap_or_default();
    match (status, code.as_str()) {
        (409, _) => "A sala está cheia (até 4 pessoas).".into(),
        (403, _) => "Sem permissão: a sala foi encerrada ou o convite venceu.".into(),
        (401, _) => "Conta desconectada. Conecte de novo em Configurações › Perfil.".into(),
        (400, _) => "Pedido inválido.".into(),
        (429, _) => "Muitas tentativas. Espere um pouco.".into(),
        _ => format!("O serviço respondeu com erro ({status})."),
    }
}

/// Faz uma chamada da sala com o token do vínculo (o token nunca sai do Rust).
pub async fn room_call(name: &str, body: Value) -> Result<Value, String> {
    let get = room_endpoint(name).ok_or("Chamada não permitida.")?;
    let token = load_token().ok_or("Conecte sua conta em Configurações › Perfil.")?;
    let url = format!("{API}/{name}");
    let req = if get { client().get(url) } else { client().post(url).header("Content-Type", "application/json").body(body.to_string()) };
    let r = req.bearer_auth(token).send().await.map_err(|_| "Sem conexão com o serviço.".to_string())?;
    let st = r.status().as_u16();
    let txt = r.text().await.unwrap_or_default();
    if st == 401 {
        log("sala: token recusado, desconectando");
        forget();
    }
    if st != 200 {
        if name != "app-ping" {
            log(&format!("sala: {name} -> {st}"));
        }
        return Err(room_error(st, &txt));
    }
    let mut v: Value = serde_json::from_str(&txt).map_err(|_| "Resposta inválida do serviço.".to_string())?;
    if name == "app-friends" {
        // a tela não carrega imagens da internet: as fotos vão prontas como data:
        if let Some(list) = v["friends"].as_array_mut() {
            for f in list.iter_mut().take(100) {
                let url = f["avatar_url"].as_str().map(String::from);
                f["avatar"] = fetch_image(url.as_deref()).await.map(Value::String).unwrap_or(Value::Null);
            }
        }
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_so_aceita_valores_conhecidos() {
        assert_eq!(clean_status(Some("dnd")).as_deref(), Some("dnd"));
        assert_eq!(clean_status(Some("idle")).as_deref(), Some("idle"));
        assert_eq!(clean_status(Some("<script>")), None);
        assert_eq!(clean_status(None), None);
    }

    #[test]
    fn sala_so_chamadas_permitidas() {
        assert_eq!(room_endpoint("app-friends"), Some(true));
        assert_eq!(room_endpoint("app-room-ticket"), Some(false));
        assert_eq!(room_endpoint("app-room-turn"), Some(false));
        assert_eq!(room_endpoint("app-diag-upload"), Some(false));
        assert_eq!(room_endpoint("app-revoke"), None);
        assert_eq!(room_endpoint("../app-token"), None);
        assert!(room_error(409, "{\"error\":\"room_full\"}").contains("cheia"));
        assert!(room_error(403, "").contains("encerrada"));
    }

    #[test]
    fn pkce_tamanhos_e_desafio() {
        let v = random_b64(32);
        assert_eq!(v.len(), 43);
        assert!(v.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        assert!(random_b64(24).len() >= 22);
        // conferido com o SHA-256 do .NET
        assert_eq!(challenge("dBjftJeZ4CVP-mJ92IJCEtwmUsizk9NZuzx1sOZjEXk"), "7V-YN4CYGDp_9Jgrj_lk3l2_Dc2L9uLG9zw2qtew3KE");
    }

    #[test]
    fn url_de_autorizacao() {
        let u = authorize_url(51234, "abc", "xyz");
        assert!(u.starts_with("https://conta.example/autorizar?client_id=lywall&"));
        assert!(u.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A51234%2Fcallback"));
        assert!(u.contains("&state=abc&code_challenge=xyz"));
    }

    #[test]
    fn retorno_do_navegador() {
        let code = "a".repeat(64);
        let ok = format!("GET /callback?code={code}&state=S1 HTTP/1.1\r\nHost: x\r\n\r\n");
        assert_eq!(parse_callback(&ok, "S1"), Callback::Code(code.clone()));
        let wrong = format!("GET /callback?code={code}&state=S2 HTTP/1.1\r\n");
        assert_eq!(parse_callback(&wrong, "S1"), Callback::Ignore);
        assert_eq!(parse_callback("GET /favicon.ico HTTP/1.1\r\n", "S1"), Callback::Ignore);
        assert_eq!(parse_callback("GET /callback?error=access_denied&state=S1 HTTP/1.1", "S1"), Callback::Denied);
        assert_eq!(parse_callback("GET /callback?error=access_denied&state=X HTTP/1.1", "S1"), Callback::Ignore);
        assert_eq!(parse_callback("GET /callback?code=zz&state=S1 HTTP/1.1", "S1"), Callback::Ignore);
        assert_eq!(parse_callback(&format!("POST /callback?code={code}&state=S1 HTTP/1.1"), "S1"), Callback::Ignore);
    }

    #[test]
    fn so_abre_o_site_da_conta() {
        assert!(open_browser("https://evil.example/x").is_err());
        assert!(open_browser("https://conta.example\" & calc").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_ida_e_volta() {
        let e = dpapi(b"segredo", true).unwrap();
        assert_ne!(e, b"segredo");
        assert_eq!(dpapi(&e, false).unwrap(), b"segredo");
    }

    #[test]
    fn decodifica_percentual() {
        assert_eq!(pct_decode("a%20b+c"), "a b c");
        assert_eq!(pct_decode("%"), "%");
    }
}
