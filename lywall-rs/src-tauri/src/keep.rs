// Cópias dos arquivos de um preset salvo em conjunto na sala.
// Pasta: <dados>\v2\Copias dos presets\<preset>\<pessoa>\<arquivo>
// Servem para carregar o preset mesmo se o original for apagado ou movido.
use crate::util::{self, media_path_ok};
use std::fs;
use std::path::{Path, PathBuf};

pub fn root() -> PathBuf {
    util::v2_dir().join("Copias dos presets")
}

/// Nome de pasta/arquivo seguro: sem barras, dois-pontos, "..", caracteres de controle etc.
pub fn clean_part(s: &str) -> Option<String> {
    let t: String = s
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    let t = t.trim().trim_matches('.').trim().chars().take(60).collect::<String>();
    (!t.is_empty() && t != "..").then_some(t)
}

/// Desfaz o encodeURIComponent da tela (cabeçalhos só aceitam ASCII).
pub fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() && s.is_char_boundary(i + 3) {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Caminho da cópia (não cria nada). O arquivo precisa ser de mídia.
pub fn target(preset: &str, owner: &str, name: &str) -> Result<PathBuf, String> {
    let (p, o, n) = (clean_part(preset), clean_part(owner), clean_part(name));
    let (Some(p), Some(o), Some(n)) = (p, o, n) else { return Err("Nome inválido.".into()) };
    let path = root().join(p).join(o).join(n);
    if !media_path_ok(&path.to_string_lossy()) {
        return Err("Só vídeo ou imagem.".into());
    }
    Ok(path)
}

/// Copia o original do disco. Se a cópia já existe com o mesmo tamanho, não copia de novo.
pub fn copy(src: &str, preset: &str, owner: &str, name: &str) -> Result<String, String> {
    if !media_path_ok(src) {
        return Err("Arquivo inválido.".into());
    }
    let dst = target(preset, owner, name)?;
    let size = fs::metadata(src).map_err(|e| e.to_string())?.len();
    if fs::metadata(&dst).map(|m| m.len() == size).unwrap_or(false) {
        return Ok(dst.to_string_lossy().into());
    }
    fs::create_dir_all(dst.parent().unwrap()).map_err(|e| e.to_string())?;
    let tmp = dst.with_extension("parcial");
    fs::copy(src, &tmp).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &dst).map_err(|e| e.to_string())?;
    Ok(dst.to_string_lossy().into())
}

/// Grava um pedaço de um arquivo recebido pela sala (não há original no disco).
/// offset 0 começa do zero; `last` fecha e devolve o caminho final.
pub fn write(preset: &str, owner: &str, name: &str, offset: u64, data: &[u8], last: bool) -> Result<Option<String>, String> {
    use std::io::{Seek, SeekFrom, Write};
    let dst = target(preset, owner, name)?;
    let tmp = dst.with_extension("parcial");
    fs::create_dir_all(dst.parent().unwrap()).map_err(|e| e.to_string())?;
    let mut f = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(offset == 0)
        .open(&tmp)
        .map_err(|e| e.to_string())?;
    f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    f.write_all(data).map_err(|e| e.to_string())?;
    drop(f);
    if !last {
        return Ok(None);
    }
    fs::rename(&tmp, &dst).map_err(|e| e.to_string())?;
    Ok(Some(dst.to_string_lossy().into()))
}

/// Apaga cópias (só dentro da pasta das cópias) e as pastas que ficarem vazias.
pub fn delete(paths: &[String]) -> usize {
    let r = root();
    let mut n = 0;
    for p in paths {
        let p = Path::new(p);
        if !p.starts_with(&r) || p.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
            continue;
        }
        if fs::remove_file(p).is_ok() {
            n += 1;
        }
        // pessoa e preset: remove se vazias
        let mut d = p.parent();
        while let Some(dir) = d {
            if dir == r || !dir.starts_with(&r) || fs::remove_dir(dir).is_err() {
                break;
            }
            d = dir.parent();
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nomes_seguros() {
        assert_eq!(clean_part("Ana").as_deref(), Some("Ana"));
        assert_eq!(clean_part("..\\..\\x").as_deref(), Some("x"));
        assert_eq!(clean_part("a/b:c").as_deref(), Some("abc"));
        assert_eq!(clean_part(".."), None);
        assert_eq!(clean_part("   "), None);
        assert!(target("p", "o", "nota.json").is_err());
        assert!(target("p", "o", "video.mp4").is_ok());
        assert_eq!(pct_decode("Ma%C3%A7%C3%A3%20v%C3%ADdeo.mp4"), "Maçã vídeo.mp4");
        assert_eq!(pct_decode("100%"), "100%");
    }

    #[test]
    fn copia_grava_e_apaga() {
        let tmp = std::env::temp_dir().join(format!("lykeep{}", std::process::id()));
        let _ = fs::create_dir_all(&tmp);
        std::env::set_var("LY_DATA_DIR", &tmp);
        util::init_data_dir(tmp.clone());
        let src = tmp.join("orig.mp4");
        fs::write(&src, b"12345").unwrap();
        let c = copy(&src.to_string_lossy(), "Noite", "Ana", "orig.mp4").unwrap();
        assert!(c.contains("Copias dos presets") && c.contains("Ana"));
        assert_eq!(fs::read(&c).unwrap(), b"12345");
        // recebido em 2 pedaços
        assert!(write("Noite", "Yuki", "dela.mp4", 0, b"ab", false).unwrap().is_none());
        let w = write("Noite", "Yuki", "dela.mp4", 2, b"cd", true).unwrap().unwrap();
        assert_eq!(fs::read(&w).unwrap(), b"abcd");
        // fora da pasta das cópias não apaga
        assert_eq!(delete(&[src.to_string_lossy().into()]), 0);
        assert!(src.exists());
        assert_eq!(delete(&[c, w]), 2);
        assert!(!root().join("Noite").exists());
        let _ = fs::remove_dir_all(&tmp);
    }
}
