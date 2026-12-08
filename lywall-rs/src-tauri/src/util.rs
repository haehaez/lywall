// Pastas de dados, registro (ly.log) e utilidades pequenas.
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

static DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

/// Pasta de dados: %APPDATA%\LY(wall) (a mesma do app antigo, para reaproveitar o cache de cópias).
/// `LY_DATA_DIR` sobrescreve (usado nos testes).
pub fn init_data_dir(app_data: PathBuf) -> PathBuf {
    let dir = std::env::var_os("LY_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| app_data.join("LY(wall)"));
    let _ = fs::create_dir_all(dir.join("v2"));
    DATA_DIR.get_or_init(|| dir).clone()
}

/// Número da "segunda instância" de teste: só em modo dev e só com `LY_INSTANCE` de 1 a 2 dígitos.
/// No instalador (release) sempre `None`, para ninguém escapar da trava de cópia única.
pub fn test_instance(debug: bool, v: Option<String>) -> Option<String> {
    if !debug {
        return None;
    }
    let n = v?.trim().to_string();
    (!n.is_empty() && n.len() <= 2 && n.chars().all(|c| c.is_ascii_digit())).then_some(n)
}

/// Só caminhos absolutos de vídeo/imagem podem ser lidos pela sala (nada de .json, chaves etc.).
pub fn media_path_ok(path: &str) -> bool {
    use crate::proxy::{IMG_EXT, VIDEO_EXT};
    let p = Path::new(path);
    p.is_absolute()
        && p.extension()
            .and_then(|e| e.to_str())
            .map(|e| {
                let e = e.to_ascii_lowercase();
                VIDEO_EXT.contains(&e.as_str()) || IMG_EXT.contains(&e.as_str())
            })
            .unwrap_or(false)
}

pub fn data_dir() -> PathBuf {
    DATA_DIR
        .get()
        .cloned()
        .unwrap_or_else(|| std::env::temp_dir().join("LY(wall)"))
}

/// Pasta só do app novo (estado, configuração em cache).
pub fn v2_dir() -> PathBuf {
    data_dir().join("v2")
}

/// Acrescenta uma linha ao ly.log (corta o arquivo quando passa de 200 KB).
pub fn log(msg: &str) {
    let f = data_dir().join("ly.log");
    if let Ok(meta) = fs::metadata(&f) {
        if meta.len() > 200_000 {
            if let Ok(old) = fs::read_to_string(&f) {
                let cut = old.len().saturating_sub(100_000);
                let start = old[cut..].find('\n').map(|i| cut + i + 1).unwrap_or(cut);
                let _ = fs::write(&f, &old[start..]);
            }
        }
    }
    if let Ok(mut h) = fs::OpenOptions::new().create(true).append(true).open(&f) {
        let _ = writeln!(h, "{} [v2] {}", chrono::Utc::now().to_rfc3339(), msg);
    }
}

/// Grava de forma atômica (arquivo temporário + renomear).
pub fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    if let Some(p) = path.parent() {
        fs::create_dir_all(p)?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data)?;
    fs::rename(&tmp, path)
}

/// Compara versões "1.2.3". Devolve -1, 0 ou 1.
#[allow(dead_code)]
pub fn cmp_version(a: &str, b: &str) -> i32 {
    let pa: Vec<i64> = a.split('.').map(|x| x.trim().parse().unwrap_or(0)).collect();
    let pb: Vec<i64> = b.split('.').map(|x| x.trim().parse().unwrap_or(0)).collect();
    for i in 0..pa.len().max(pb.len()) {
        let d = pa.get(i).copied().unwrap_or(0) - pb.get(i).copied().unwrap_or(0);
        if d != 0 {
            return if d > 0 { 1 } else { -1 };
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sala_so_le_midia_com_caminho_absoluto() {
        assert!(media_path_ok("C:\\x\\v.MP4"));
        assert!(media_path_ok("C:\\x\\f.jpeg"));
        assert!(media_path_ok("C:\\x\\foto.JFIF"));
        assert!(media_path_ok("C:\\x\\cam.mts"));
        assert!(!media_path_ok("v.mp4"));
        assert!(!media_path_ok("C:\\x\\keys\\update-private.pem"));
        assert!(!media_path_ok("C:\\x\\state.json"));
        assert!(!media_path_ok("C:\\x\\semext"));
    }
    #[test]
    fn segunda_instancia_so_em_dev_e_com_numero() {
        assert_eq!(test_instance(true, Some("2".into())), Some("2".into()));
        assert_eq!(test_instance(false, Some("2".into())), None); // instalador nunca
        assert_eq!(test_instance(true, None), None);
        assert_eq!(test_instance(true, Some("".into())), None);
        assert_eq!(test_instance(true, Some("..\\x".into())), None);
        assert_eq!(test_instance(true, Some("123".into())), None);
    }
    #[test]
    fn compara_versoes() {
        assert_eq!(cmp_version("1.7.10", "1.7.9"), 1);
        assert_eq!(cmp_version("1.7", "1.7.0"), 0);
        assert_eq!(cmp_version("1.0.33", "1.1"), -1);
    }
}
