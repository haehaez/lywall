// Importa os dados do app antigo (Electron): presets, sessão, perfil e metrônomo.
// O Electron guarda o localStorage num LevelDB em <dados>\Local Storage\leveldb.
// Chave: "_file://" + 0x00 + 0x01 + nome (latin-1). Valor: 0x00 + UTF-16LE ou 0x01 + latin-1.
// A pasta é copiada para um lugar temporário antes de abrir (o original fica intacto).
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

use crate::store;
use crate::util::{data_dir, log};

/// Nome no localStorage antigo -> chave no app novo.
const KEYS: &[(&str, &str)] = &[
    ("pdv:presets", "presets"),
    ("ly:session", "session"),
    ("ly:profile", "profile"),
    ("ly:metro", "metro"),
    ("ly:opt:restore", "opt_restore"),
];

pub fn decode_value(raw: &[u8]) -> Option<String> {
    let (tag, rest) = raw.split_first()?;
    match tag {
        0 => {
            if rest.len() % 2 != 0 {
                return None;
            }
            let u: Vec<u16> = rest.chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            String::from_utf16(&u).ok()
        }
        1 => Some(rest.iter().map(|&b| b as char).collect()),
        _ => None,
    }
}

/// Devolve o nome da chave se ela for do localStorage da página antiga (origem file://).
pub fn decode_key(raw: &[u8]) -> Option<String> {
    let prefix = b"_file://\x00";
    let rest = raw.strip_prefix(prefix.as_slice())?;
    let (tag, name) = rest.split_first()?;
    match tag {
        1 => Some(name.iter().map(|&b| b as char).collect()),
        0 => decode_value(&[&[0u8][..], name].concat()),
        _ => None,
    }
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let n = e.file_name();
        if n == "LOCK" {
            continue;
        }
        if e.file_type()?.is_file() {
            std::fs::copy(e.path(), to.join(n))?;
        }
    }
    Ok(())
}

/// Lê todas as chaves do localStorage antigo que interessam.
pub fn read_old(db_dir: &Path) -> Result<Map<String, Value>, String> {
    let tmp: PathBuf = std::env::temp_dir().join(format!("lywall-import-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    copy_dir(db_dir, &tmp).map_err(|e| format!("não foi possível copiar os dados antigos: {}", e))?;
    let mut out = Map::new();
    {
        let mut opt = rusty_leveldb::Options::default();
        opt.create_if_missing = false;
        let mut db = rusty_leveldb::DB::open(&tmp, opt).map_err(|e| format!("dados antigos ilegíveis: {}", e))?;
        use rusty_leveldb::LdbIterator;
        let mut it = db.new_iter().map_err(|e| e.to_string())?;
        while let Some((k, v)) = it.next() {
            let Some(name) = decode_key(&k[..]) else { continue };
            let Some((_, new_key)) = KEYS.iter().find(|(o, _)| *o == name) else { continue };
            let Some(txt) = decode_value(&v[..]) else { continue };
            let val = serde_json::from_str::<Value>(&txt).unwrap_or(Value::String(txt));
            out.insert(new_key.to_string(), val);
        }
    }
    let _ = std::fs::remove_dir_all(&tmp);
    Ok(out)
}

/// Importa uma vez. Devolve um resumo para a interface.
pub fn import_old() -> Result<Value, String> {
    if store::exists("imported") {
        return Ok(json!({ "done": false, "reason": "já importado" }));
    }
    let db = data_dir().join("Local Storage").join("leveldb");
    if !db.exists() {
        let _ = store::set("imported", &json!({ "at": chrono::Utc::now().to_rfc3339(), "found": false }));
        return Ok(json!({ "done": false, "reason": "sem dados antigos" }));
    }
    let data = read_old(&db)?;
    let mut summary = Map::new();
    for (k, v) in &data {
        // não sobrescreve o que o app novo já tiver salvo
        if store::exists(k) {
            continue;
        }
        let v = if k == "opt_restore" { json!(v.as_str() != Some("0")) } else { v.clone() };
        store::set(k, &json!({ "legacy": true, "data": v }))?;
        let n = match k.as_str() {
            "presets" => v.as_array().map(|a| a.len()).unwrap_or(0),
            "session" => v["tiles"].as_array().map(|a| a.len()).unwrap_or(0),
            _ => 1,
        };
        summary.insert(k.clone(), json!(n));
    }
    store::set("imported", &json!({ "at": chrono::Utc::now().to_rfc3339(), "found": true, "keys": summary.clone() }))?;
    log(&format!("dados do app antigo importados: {}", Value::Object(summary.clone())));
    Ok(json!({ "done": true, "keys": summary }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodifica_chaves_e_valores() {
        assert_eq!(decode_key(b"_file://\x00\x01pdv:presets").as_deref(), Some("pdv:presets"));
        assert_eq!(decode_key(b"META:file://"), None);
        assert_eq!(decode_value(b"\x01[1]").as_deref(), Some("[1]"));
        let utf16: Vec<u8> = std::iter::once(0u8).chain("ção".encode_utf16().flat_map(|c| c.to_le_bytes())).collect();
        assert_eq!(decode_value(&utf16).as_deref(), Some("ção"));
    }

    #[test]
    fn le_leveldb_de_verdade() {
        let d = std::env::temp_dir().join(format!("lyldb{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        {
            let mut db = rusty_leveldb::DB::open(&d, rusty_leveldb::Options::default()).unwrap();
            db.put(b"_file://\x00\x01pdv:presets", b"\x01[{\"name\":\"A\",\"tiles\":[]}]").unwrap();
            let v: Vec<u8> = std::iter::once(0u8).chain("{\"remind\":5}".encode_utf16().flat_map(|c| c.to_le_bytes())).collect();
            db.put(b"_file://\x00\x01ly:profile", &v).unwrap();
            db.put(b"_file://\x00\x01ly:pin", b"\x01segredo").unwrap();
            db.flush().unwrap();
        }
        let m = read_old(&d).unwrap();
        assert_eq!(m["presets"][0]["name"], "A");
        assert_eq!(m["profile"]["remind"], 5);
        assert!(!m.contains_key("pin"), "o PIN não é importado");
        let _ = std::fs::remove_dir_all(&d);
    }
}
