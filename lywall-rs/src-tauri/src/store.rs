// Estado salvo do app (presets, sessão, perfil, preferências): um JSON por chave em <dados>\v2\state.
use serde_json::Value;
use std::path::PathBuf;

use crate::util::{v2_dir, write_atomic};

const MAX_BYTES: usize = 20 * 1024 * 1024;

pub fn valid_key(k: &str) -> bool {
    !k.is_empty() && k.len() <= 64 && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn file(k: &str) -> PathBuf {
    v2_dir().join("state").join(format!("{}.json", k))
}

pub fn get(k: &str) -> Result<Option<Value>, String> {
    if !valid_key(k) {
        return Err("chave inválida".into());
    }
    match std::fs::read_to_string(file(k)) {
        Ok(t) => Ok(serde_json::from_str(&t).ok()),
        Err(_) => Ok(None),
    }
}

pub fn set(k: &str, v: &Value) -> Result<(), String> {
    if !valid_key(k) {
        return Err("chave inválida".into());
    }
    let s = v.to_string();
    if s.len() > MAX_BYTES {
        return Err("dados grandes demais".into());
    }
    write_atomic(&file(k), s.as_bytes()).map_err(|e| e.to_string())
}

pub fn exists(k: &str) -> bool {
    valid_key(k) && file(k).exists()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn valida_chave() {
        assert!(valid_key("presets"));
        assert!(valid_key("sessao_1"));
        assert!(!valid_key("../x"));
        assert!(!valid_key(""));
        assert!(!valid_key("a b"));
    }
}
