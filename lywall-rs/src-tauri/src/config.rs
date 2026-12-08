// Configuração remota (features, textos, números, avisos, manutenção), assinada com Ed25519.
// O texto assinado é o canonJSON do objeto sem "sig".
use base64::Engine;
use ed25519_dalek::pkcs8::DecodePublicKey;
use ed25519_dalek::{Signature, VerifyingKey};
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

use crate::util::{log, v2_dir, write_atomic};

pub const UPDATE_URL: &str = "https://raw.githubusercontent.com/haehaez/lywall/main/update/";
const PUBLIC_PEM: &str = include_str!("../../../update-public.pem");

pub fn public_key() -> Option<VerifyingKey> {
    VerifyingKey::from_public_key_pem(PUBLIC_PEM.trim()).ok()
}

/// Número no mesmo formato do JSON.stringify do JavaScript.
fn js_number(n: &serde_json::Number) -> String {
    if n.is_i64() || n.is_u64() {
        return n.to_string();
    }
    let f = n.as_f64().unwrap_or(0.0);
    if f.fract() == 0.0 && f.abs() < 1e21 {
        return format!("{:.0}", f);
    }
    n.to_string()
}

/// Igual ao canonJSON do JS: chaves em ordem, sem espaços.
pub fn canon_json(v: &Value) -> String {
    match v {
        Value::Array(a) => format!("[{}]", a.iter().map(canon_json).collect::<Vec<_>>().join(",")),
        Value::Object(o) => {
            let mut keys: Vec<&String> = o.keys().collect();
            keys.sort();
            let parts: Vec<String> = keys
                .into_iter()
                .map(|k| format!("{}:{}", serde_json::to_string(k).unwrap(), canon_json(&o[k])))
                .collect();
            format!("{{{}}}", parts.join(","))
        }
        Value::Number(n) => js_number(n),
        other => serde_json::to_string(other).unwrap(),
    }
}

/// Confere a assinatura de uma configuração.
pub fn sig_ok(c: &Value, key: Option<&VerifyingKey>) -> bool {
    let (Some(key), Some(obj)) = (key, c.as_object()) else { return false };
    let Some(sig) = obj.get("sig").and_then(|s| s.as_str()) else { return false };
    let Ok(raw) = base64::engine::general_purpose::STANDARD.decode(sig) else { return false };
    let Ok(sig) = Signature::from_slice(&raw) else { return false };
    let mut rest = obj.clone();
    rest.remove("sig");
    key.verify_strict(canon_json(&Value::Object(rest)).as_bytes(), &sig).is_ok()
}

pub struct ConfigState(pub Mutex<Option<Value>>);

fn cache_file() -> std::path::PathBuf {
    v2_dir().join("config-cache.json")
}

/// Lê o cache local (só se a assinatura conferir).
pub fn load_cache() -> Option<Value> {
    let txt = std::fs::read_to_string(cache_file()).ok()?;
    let v: Value = serde_json::from_str(&txt).ok()?;
    if sig_ok(&v, public_key().as_ref()) {
        log(&format!("configuração {} carregada do cache (assinatura ok)", v["updatedAt"].as_str().unwrap_or("?")));
        Some(v)
    } else {
        None
    }
}

pub fn number(state: &ConfigState, key: &str, def: f64) -> f64 {
    state.0.lock().unwrap().as_ref().and_then(|c| c["numbers"][key].as_f64()).unwrap_or(def)
}

/// Decide se uma configuração nova substitui a atual (nunca volta para uma mais antiga).
pub fn accept(cur: Option<&Value>, new: &Value) -> bool {
    let nu = new["updatedAt"].as_str().unwrap_or("");
    match cur {
        Some(c) => nu >= c["updatedAt"].as_str().unwrap_or(""),
        None => true,
    }
}

/// Busca a configuração publicada, confere e guarda. Devolve a atual.
pub async fn refresh(app: &AppHandle, state: &ConfigState) -> Option<Value> {
    let url = format!("{}config.json?t={}", UPDATE_URL, chrono::Utc::now().timestamp_millis());
    let got = async {
        let r = reqwest::Client::new().get(&url).header("cache-control", "no-store").send().await.ok()?;
        if !r.status().is_success() {
            return None;
        }
        r.text().await.ok()
    }
    .await;
    if let Some(txt) = got {
        match serde_json::from_str::<Value>(&txt) {
            Ok(c1) if sig_ok(&c1, public_key().as_ref()) => {
                let mut cur = state.0.lock().unwrap();
                if accept(cur.as_ref(), &c1) {
                    let changed = cur.as_ref() != Some(&c1);
                    *cur = Some(c1.clone());
                    drop(cur);
                    let _ = write_atomic(&cache_file(), c1.to_string().as_bytes());
                    if changed {
                        log(&format!("configuração {} aceita (assinatura ok)", c1["updatedAt"].as_str().unwrap_or("?")));
                        let _ = app.emit("cfg:changed", &c1);
                    }
                }
            }
            Ok(_) => log("configuração recusada: assinatura inválida"),
            Err(e) => log(&format!("configuração: {}", e)),
        }
    }
    state.0.lock().unwrap().clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canon_igual_ao_js() {
        let v: Value = serde_json::from_str(r#"{"b":1,"a":[true,null,"x\"y"],"c":{"z":2.5,"y":1.0}}"#).unwrap();
        assert_eq!(canon_json(&v), r#"{"a":[true,null,"x\"y"],"b":1,"c":{"y":1,"z":2.5}}"#);
    }

    #[test]
    fn assinatura_da_config_publicada_confere() {
        let txt = include_str!("../../../update/config.json");
        let v: Value = serde_json::from_str(txt).unwrap();
        let k = public_key().expect("chave pública");
        assert!(sig_ok(&v, Some(&k)));
        // qualquer mudança invalida
        let mut w = v.clone();
        w["features"]["timer"]["on"] = Value::Bool(false);
        assert!(!sig_ok(&w, Some(&k)));
        assert!(!sig_ok(&v, None));
    }

    #[test]
    fn nunca_volta_para_config_antiga() {
        let a: Value = serde_json::json!({"updatedAt":"2026-11-09T00:00:00Z"});
        let b: Value = serde_json::json!({"updatedAt":"2026-11-10T00:00:00Z"});
        assert!(accept(Some(&a), &b));
        assert!(!accept(Some(&b), &a));
        assert!(accept(None, &a));
    }
}
