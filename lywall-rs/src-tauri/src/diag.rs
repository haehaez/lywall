// Relatório de diagnóstico: cabeçalho + fim do ly.log, com tudo que identifica a pessoa removido.
use crate::util;

const MAX_LINHAS: usize = 400;
const MAX_BYTES: usize = 60_000;

fn word(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '%' | '+' | '-')
}

/// Caminhos do Windows (`C:\...`) viram `<caminho>.ext` (some pasta, usuário e nome do arquivo).
fn mask_paths(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        let drive = c[i].is_ascii_alphabetic()
            && c.get(i + 1) == Some(&':')
            && matches!(c.get(i + 2), Some('\\') | Some('/'))
            && (i == 0 || !c[i - 1].is_ascii_alphanumeric());
        if !drive {
            out.push(c[i]);
            i += 1;
            continue;
        }
        // até um delimitador forte
        let mut end = i;
        while end < c.len() && !matches!(c[end], '"' | '\'' | '<' | '>' | '|' | '\n' | '\r') {
            end += 1;
        }
        // termina na 1ª extensão (".ext" de 1 a 5 letras/números) seguida de fim ou de algo que não é letra
        let mut stop = None;
        let mut j = i + 3;
        while j < end {
            if c[j] == '.' {
                let mut k = j + 1;
                while k < end && c[k].is_ascii_alphanumeric() && k - j <= 5 {
                    k += 1;
                }
                if k - j >= 2 && k - j <= 6 && (k >= end || !c[k].is_ascii_alphanumeric()) && c.get(k) != Some(&'\\') {
                    stop = Some((j, k));
                    break;
                }
            }
            j += 1;
        }
        match stop {
            Some((a, b)) => {
                out.push_str("<caminho>");
                out.extend(&c[a..b]);
                i = b;
            }
            None => {
                // sem extensão: vai até o 1º espaço
                let mut k = i;
                while k < end && !c[k].is_whitespace() {
                    k += 1;
                }
                out.push_str("<caminho>");
                i = k.max(i + 1);
            }
        }
    }
    out
}

fn mask_emails(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let mut out: Vec<char> = Vec::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '@' {
            let mut l = out.len();
            while l > 0 && word(out[l - 1]) {
                l -= 1;
            }
            let mut r = i + 1;
            while r < c.len() && word(c[r]) {
                r += 1;
            }
            let dom: String = c[i + 1..r].iter().collect();
            if l < out.len() && dom.contains('.') && !dom.ends_with('.') {
                out.truncate(l);
                out.extend("<email>".chars());
                i = r;
                continue;
            }
        }
        out.push(c[i]);
        i += 1;
    }
    out.into_iter().collect()
}

/// Sequências longas de letras/números (chaves, tokens, hashes) viram `<oculto>`.
fn mask_secrets(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let tok = |x: char| x.is_ascii_alphanumeric() || matches!(x, '_' | '-' | '=' | '+' | '/');
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        if tok(c[i]) {
            let mut j = i;
            while j < c.len() && tok(c[j]) {
                j += 1;
            }
            if j - i >= 32 {
                out.push_str("<oculto>");
            } else {
                out.extend(&c[i..j]);
            }
            i = j;
        } else {
            out.push(c[i]);
            i += 1;
        }
    }
    out
}

/// Tira tudo que identifica a pessoa de uma linha de log.
pub fn sanitize(line: &str) -> String {
    mask_secrets(&mask_emails(&mask_paths(line)))
}

/// Monta o texto do relatório (o que a pessoa vê antes de enviar é exatamente isto).
pub fn build(version: &str, ffmpeg: bool, log: &str) -> String {
    let mut out = String::new();
    out.push_str("Relatório do LY(wall)\n");
    out.push_str(&format!("Versão: {version}\n"));
    out.push_str(&format!("Sistema: {} {}\n", std::env::consts::OS, std::env::consts::ARCH));
    out.push_str(&format!("ffmpeg: {}\n", if ffmpeg { "ok" } else { "não encontrado" }));
    out.push_str("Horas em UTC. Caminhos, e-mails e chaves foram removidos.\n\n");
    let lines: Vec<&str> = log.lines().collect();
    let from = lines.len().saturating_sub(MAX_LINHAS);
    let mut body = String::new();
    for l in &lines[from..] {
        body.push_str(&sanitize(l));
        body.push('\n');
    }
    if body.len() > MAX_BYTES {
        let mut cut = body.len() - MAX_BYTES;
        while !body.is_char_boundary(cut) {
            cut += 1;
        }
        body = body[cut..].to_string();
    }
    out.push_str(&body);
    out
}

/// Lê o ly.log e monta o relatório.
pub fn report(version: &str, ffmpeg: bool) -> String {
    let log = std::fs::read_to_string(util::data_dir().join("ly.log")).unwrap_or_default();
    build(version, ffmpeg, &log)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caminho_some_e_fica_so_a_extensao() {
        let s = sanitize("sala: enviado C:\\Users\\Maria Silva\\Meus Vídeos\\festa 2024.mp4 (2.7 MB)");
        assert_eq!(s, "sala: enviado <caminho>.mp4 (2.7 MB)");
        assert!(!s.contains("Maria"));
        let s = sanitize("erro em \"D:/fotos/a.jpg\" depois");
        assert_eq!(s, "erro em \"<caminho>.jpg\" depois");
    }

    #[test]
    fn caminho_sem_extensao_vai_ate_o_espaco() {
        assert_eq!(sanitize("pasta C:\\Users\\joao\\AppData ok"), "pasta <caminho> ok");
    }

    #[test]
    fn email_e_token_somem() {
        assert_eq!(sanitize("conta maria.s@gmail.com entrou"), "conta <email> entrou");
        assert_eq!(sanitize("@Ana ficou"), "@Ana ficou");
        let tok = "a".repeat(40);
        assert_eq!(sanitize(&format!("token {tok} fim")), "token <oculto> fim");
        assert_eq!(sanitize("hash curto abc123 fica"), "hash curto abc123 fica");
    }

    #[test]
    fn relatorio_tem_cabecalho_e_limita_linhas() {
        let log: String = (0..1000).map(|i| format!("linha {i}\n")).collect();
        let r = build("2.0.11", true, &log);
        assert!(r.contains("Versão: 2.0.11"));
        assert!(r.contains("linha 999"));
        assert!(!r.contains("linha 599\n"));
        assert!(r.contains("linha 600\n"));
    }

    #[test]
    fn relatorio_nunca_passa_do_limite() {
        let log: String = (0..400).map(|_| format!("{}\n", "ç ".repeat(300))).collect();
        assert!(build("1", false, &log).len() < MAX_BYTES + 400);
    }
}
