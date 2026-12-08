// Cópias leves com o ffmpeg:
//  - vídeo: cópia em altura menor (NVENC se houver, senão libx264), uma de cada vez;
//  - imagem: cópia reduzida com Lanczos (evita serrilhado em fios finos); GIF vira WebP animado.
// Cache em <dados>\proxies, limite de 3 GB (apaga os mais antigos).
use serde::Serialize;
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Notify, Semaphore};

use crate::util::log;

const MAX_CACHE: u64 = 3 * 1024 * 1024 * 1024;
#[cfg(windows)]
const FLAGS: u32 = 0x0800_0000 | 0x0000_4000; // sem janela + prioridade abaixo do normal

// Iguais a src/lib/media.ts (VIDEO_EXT, IMG_EXT + gif).
pub const VIDEO_EXT: &[&str] = &[
    "mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", "flv", "f4v", "mpg", "mpeg", "m2v", "ts", "mts", "m2ts", "3gp",
    "3g2", "ogv", "asf", "vob", "divx",
];
pub const IMG_EXT: &[&str] =
    &["jpg", "jpeg", "jfif", "jpe", "pjpeg", "pjp", "png", "apng", "webp", "bmp", "avif", "ico", "gif"];

pub fn ext_of(p: &str) -> String {
    Path::new(p).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct ProxyResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub cached: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub same: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub cancelled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoder: Option<String>,
}

impl ProxyResult {
    fn err(m: &str) -> Self {
        Self { ok: false, error: Some(m.into()), ..Default::default() }
    }
    fn done(p: &Path) -> Self {
        Self { ok: true, path: Some(p.to_string_lossy().into()), ..Default::default() }
    }
}

/// Caminho do ffmpeg: LY_FFMPEG (testes) ou ffmpeg.exe ao lado do programa.
pub fn ffmpeg_bin() -> Option<PathBuf> {
    if let Some(p) = std::env::var_os("LY_FFMPEG") {
        return Some(PathBuf::from(p));
    }
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    for n in ["ffmpeg.exe", "ffmpeg-x86_64-pc-windows-msvc.exe", "ffmpeg"] {
        let p = dir.join(n);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn command(bin: &Path) -> Command {
    let mut c = Command::new(bin);
    c.stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    c.creation_flags(FLAGS);
    c
}

fn mtime_ms(m: &std::fs::Metadata) -> u128 {
    m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0)
}

fn key_of(tag: &str, src: &str, extra: u32) -> Option<String> {
    let m = std::fs::metadata(src).ok()?;
    let mut h = Sha1::new();
    h.update(format!("{}|{}|{}|{}|{}", tag, src, m.len(), mtime_ms(&m), extra));
    Some(hex::encode(h.finalize())[..24].to_string())
}

fn touch(p: &Path) {
    if let Ok(f) = std::fs::OpenOptions::new().append(true).open(p) {
        let _ = f.set_modified(SystemTime::now());
    }
}

fn is_part(name: &str) -> bool {
    [".part.mp4", ".part.jpg", ".part.png", ".part.webp"].iter().any(|s| name.ends_with(s))
}

/// Apaga sobras ".part" e mantém o cache abaixo do limite.
pub fn prune(dir: &Path, max: u64) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut list = vec![];
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        let Ok(m) = e.metadata() else { continue };
        if !m.is_file() {
            continue;
        }
        if is_part(&name) {
            let _ = std::fs::remove_file(e.path());
            continue;
        }
        list.push((e.path(), m.len(), mtime_ms(&m)));
    }
    list.sort_by_key(|x| x.2);
    let mut total: u64 = list.iter().map(|x| x.1).sum();
    for (p, size, _) in list {
        if total <= max {
            break;
        }
        let _ = std::fs::remove_file(&p);
        total -= size;
    }
}

struct Job {
    cancelled: AtomicBool,
    kill: Notify,
}

pub struct ProxyManager {
    dir: PathBuf,
    video_gate: Semaphore,
    image_gate: Semaphore,
    jobs: Mutex<HashMap<String, Arc<Job>>>,
    nvenc: tokio::sync::OnceCell<bool>,
}

impl ProxyManager {
    pub fn new(dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&dir);
        prune(&dir, MAX_CACHE);
        Self {
            dir,
            video_gate: Semaphore::new(1),
            image_gate: Semaphore::new(1),
            jobs: Mutex::new(HashMap::new()),
            nvenc: tokio::sync::OnceCell::new(),
        }
    }

    /// Testa uma vez se o encoder da placa NVIDIA funciona.
    async fn has_nvenc(&self, bin: &Path) -> bool {
        *self
            .nvenc
            .get_or_init(|| async {
                let mut c = command(bin);
                c.args(["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=320x240:d=0.3",
                    "-c:v", "h264_nvenc", "-pix_fmt", "yuv420p", "-f", "null", "-"])
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                match c.spawn() {
                    Ok(mut ch) => matches!(tokio::time::timeout(Duration::from_secs(8), ch.wait()).await, Ok(Ok(s)) if s.success()),
                    Err(_) => false,
                }
            })
            .await
    }

    pub fn cancel(&self, id: &str) -> bool {
        if let Some(j) = self.jobs.lock().unwrap().get(id) {
            j.cancelled.store(true, Ordering::SeqCst);
            j.kill.notify_one();
            return true;
        }
        false
    }

    pub fn cancel_all(&self) {
        for j in self.jobs.lock().unwrap().values() {
            j.cancelled.store(true, Ordering::SeqCst);
            j.kill.notify_one();
        }
    }

    /// Cópia leve de vídeo com altura `height`. `progress` recebe 0–99.
    /// `height` = 0: cópia compatível (H.264) de um vídeo que o WebView2 não toca (ex.: HEVC),
    /// no tamanho original (menor lado até 1080) e com qualidade alta.
    pub async fn start_video(&self, id: String, src: String, height: u32, progress: impl Fn(u32) + Send + Sync) -> ProxyResult {
        let Some(key) = key_of("vid", &src, height) else { return ProxyResult::err("Arquivo não encontrado.") };
        let out = self.dir.join(format!("{}_{}.mp4", key, height));
        if out.exists() {
            touch(&out);
            return ProxyResult { cached: true, ..ProxyResult::done(&out) };
        }
        let job = Arc::new(Job { cancelled: AtomicBool::new(false), kill: Notify::new() });
        self.jobs.lock().unwrap().insert(id.clone(), job.clone());
        let _permit = self.video_gate.acquire().await.unwrap();
        let r = if job.cancelled.load(Ordering::SeqCst) {
            ProxyResult { cancelled: true, ..Default::default() }
        } else {
            match ffmpeg_bin() {
                None => ProxyResult::err("ffmpeg não encontrado."),
                Some(bin) => {
                    let nv = self.has_nvenc(&bin).await;
                    let mut r = video_attempt(&bin, &src, height, &out, nv, &job, &progress).await;
                    if !r.ok && nv && !r.cancelled && !job.cancelled.load(Ordering::SeqCst) {
                        log(&format!("proxy: a placa falhou, repetindo na CPU ({})", r.error.clone().unwrap_or_default()));
                        r = video_attempt(&bin, &src, height, &out, false, &job, &progress).await;
                    }
                    r
                }
            }
        };
        self.jobs.lock().unwrap().remove(&id);
        log(&format!(
            "proxy: {} {}",
            if height == 0 { "compatível".to_string() } else { format!("{height}p") },
            if r.ok {
                if r.same { "já era menor".into() } else { format!("ok com {}", r.encoder.clone().unwrap_or("?".into())) }
            } else {
                format!("falhou: {}", r.error.clone().unwrap_or(if r.cancelled { "cancelado".into() } else { "?".into() }))
            }
        ));
        r
    }

    /// Vídeo que o WebView2 não toca (ex.: HEVC): converte para H.264 **enquanto toca**.
    /// Entrega MP4 fragmentado em pedaços (`on_chunk`) para a página tocar na hora (MediaSource);
    /// `on_start(tem_audio)` vem antes do primeiro pedaço. No fim grava a cópia no cache
    /// (a mesma da cópia compatível), e das próximas vezes ela abre direto.
    pub async fn live_video(&self, id: String, src: String, on_start: impl Fn(bool), on_chunk: impl Fn(Vec<u8>)) -> ProxyResult {
        let Some(key) = key_of("vid", &src, 0) else { return ProxyResult::err("Arquivo não encontrado.") };
        let out = self.dir.join(format!("{}_0.mp4", key));
        if out.exists() {
            touch(&out);
            return ProxyResult { cached: true, ..ProxyResult::done(&out) };
        }
        let Some(bin) = ffmpeg_bin() else { return ProxyResult::err("ffmpeg não encontrado.") };
        let audio = has_audio(&bin, &src).await;
        on_start(audio);
        let job = Arc::new(Job { cancelled: AtomicBool::new(false), kill: Notify::new() });
        self.jobs.lock().unwrap().insert(id.clone(), job.clone());
        let frag = out.with_extension("live.part.mp4");
        let r = live_attempt(&bin, &src, audio, &frag, &out, &job, &on_chunk).await;
        self.jobs.lock().unwrap().remove(&id);
        let _ = std::fs::remove_file(&frag);
        log(&format!("proxy: ao vivo {}", if r.ok { "ok".to_string() } else { r.error.clone().unwrap_or(if r.cancelled { "cancelado".into() } else { "?".into() }) }));
        r
    }

    /// Cópia reduzida de imagem com largura `width`.
    pub async fn shrink_image(&self, src: String, width: u32) -> ProxyResult {
        let e = ext_of(&src);
        // formatos com transparência ficam em PNG (jpg perderia o fundo transparente)
        let out_ext = if e == "gif" {
            "webp"
        } else if matches!(e.as_str(), "png" | "apng" | "ico" | "webp" | "avif") {
            "png"
        } else {
            "jpg"
        };
        let Some(key) = key_of("img", &src, width) else { return ProxyResult::err("Arquivo não encontrado.") };
        let out = self.dir.join(format!("img_{}_{}.{}", key, width, out_ext));
        let _permit = self.image_gate.acquire().await.unwrap();
        if out.exists() {
            touch(&out);
            return ProxyResult { cached: true, ..ProxyResult::done(&out) };
        }
        let Some(bin) = ffmpeg_bin() else { return ProxyResult::err("ffmpeg não encontrado.") };
        let tmp = out.with_extension(format!("part.{}", out_ext));
        let gif = out_ext == "webp";
        let mut c = command(&bin);
        c.args(["-hide_banner", "-loglevel", "error", "-y", "-i", &src]);
        if !gif {
            c.args(["-frames:v", "1"]);
        }
        c.args(["-vf", &format!("scale=w={}:h=-2:flags=lanczos+accurate_rnd+full_chroma_int", width)]);
        if gif {
            c.args(["-c:v", "libwebp_anim", "-quality", "90", "-loop", "0"]);
        } else if out_ext == "jpg" {
            c.args(["-q:v", "2"]);
        }
        c.arg(&tmp).stdout(Stdio::null()).stderr(Stdio::piped());
        let Ok(mut ch) = c.spawn() else { return ProxyResult::err("Não foi possível iniciar o ffmpeg.") };
        let mut err = String::new();
        let mut se = ch.stderr.take().unwrap();
        let limit = Duration::from_secs(if gif { 240 } else { 60 });
        let status = tokio::time::timeout(limit, async {
            let _ = se.read_to_string(&mut err).await;
            ch.wait().await
        })
        .await;
        if let Ok(Ok(s)) = status {
            if s.success() && std::fs::rename(&tmp, &out).is_ok() {
                return ProxyResult::done(&out);
            }
        }
        let _ = std::fs::remove_file(&tmp);
        let tail: String = err.trim().chars().rev().take(120).collect::<Vec<_>>().into_iter().rev().collect();
        let tail = if tail.is_empty() && status.is_err() { format!("tempo esgotado ({}s)", limit.as_secs()) } else { tail };
        log(&format!("imagem: falhou {}", tail));
        ProxyResult::err("Não foi possível reduzir a imagem.")
    }
}

/// Filtro que limita o menor lado a `t` (sem aumentar) e deixa as medidas pares.
fn scale_filter(t: u32) -> String {
    format!("scale=w='if(gt(iw,ih),-2,min(iw,{t}))':h='if(gt(iw,ih),min(ih,{t}),-2)',scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p")
}

/// O arquivo tem faixa de áudio? (lê o cabeçalho que o ffmpeg descreve)
async fn has_audio(bin: &Path, src: &str) -> bool {
    let mut c = command(bin);
    c.args(["-hide_banner", "-i", src]).stdout(Stdio::null()).stderr(Stdio::piped());
    let Ok(ch) = c.spawn() else { return true };
    match tokio::time::timeout(Duration::from_secs(10), ch.wait_with_output()).await {
        Ok(Ok(o)) => stream_has_audio(&String::from_utf8_lossy(&o.stderr)),
        _ => true,
    }
}

pub fn stream_has_audio(desc: &str) -> bool {
    desc.lines().any(|l| l.contains("Stream #") && l.contains("Audio:"))
}

/// Argumentos do ffmpeg da conversão ao vivo (MP4 fragmentado na saída padrão).
pub fn live_args(src: &str, audio: bool) -> Vec<String> {
    let mut a: Vec<String> = ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-map", "0:v:0"].iter().map(|s| s.to_string()).collect();
    if audio {
        a.extend(["-map", "0:a:0", "-c:a", "aac", "-ac", "2", "-b:a", "128k"].iter().map(|s| s.to_string()));
    }
    a.extend(
        ["-sn", "-dn", "-vf", &scale_filter(1080), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "22",
            "-profile:v", "high", "-level", "4.1", "-pix_fmt", "yuv420p", "-g", "48",
            "-movflags", "frag_keyframe+empty_moov+default_base_moof", "-f", "mp4", "pipe:1"]
            .iter()
            .map(|s| s.to_string()),
    );
    a
}

async fn live_attempt(bin: &Path, src: &str, audio: bool, frag: &Path, out: &Path, job: &Job, on_chunk: &impl Fn(Vec<u8>)) -> ProxyResult {
    use std::io::Write;
    let mut c = command(bin);
    c.args(live_args(src, audio)).stdout(Stdio::piped()).stderr(Stdio::piped());
    let Ok(mut ch) = c.spawn() else { return ProxyResult::err("Não foi possível iniciar o ffmpeg.") };
    let mut so = ch.stdout.take().unwrap();
    let mut se = ch.stderr.take().unwrap();
    let errs = tokio::spawn(async move {
        let mut s = String::new();
        let _ = se.read_to_string(&mut s).await;
        s
    });
    let Ok(mut file) = std::fs::File::create(frag) else { return ProxyResult::err("Não foi possível gravar a cópia.") };
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        tokio::select! {
            _ = job.kill.notified() => { let _ = ch.start_kill(); break; }
            n = so.read(&mut buf) => match n {
                Ok(n) if n > 0 => {
                    let _ = file.write_all(&buf[..n]);
                    on_chunk(buf[..n].to_vec());
                }
                _ => break,
            },
        }
    }
    drop(file);
    let status = ch.wait().await;
    let err = errs.await.unwrap_or_default();
    if job.cancelled.load(Ordering::SeqCst) {
        return ProxyResult { cancelled: true, ..Default::default() };
    }
    if !matches!(status, Ok(s) if s.success()) {
        let tail: String = err.trim().chars().rev().take(160).collect::<Vec<_>>().into_iter().rev().collect();
        return ProxyResult::err(&format!("Não foi possível converter o vídeo. {tail}"));
    }
    // guarda no cache como MP4 comum (índice no começo), sem converter de novo
    let tmp = out.with_extension("part.mp4");
    let mut r = command(bin);
    r.args(["-hide_banner", "-loglevel", "error", "-y", "-i"]).arg(frag).args(["-c", "copy", "-movflags", "+faststart"]).arg(&tmp)
        .stdout(Stdio::null()).stderr(Stdio::null());
    let ok = match r.spawn() {
        Ok(ch) => matches!(tokio::time::timeout(Duration::from_secs(120), ch.wait_with_output()).await, Ok(Ok(o)) if o.status.success()),
        Err(_) => false,
    };
    if ok && std::fs::rename(&tmp, out).is_ok() {
        ProxyResult { encoder: Some("CPU".into()), ..ProxyResult::done(out) }
    } else {
        let _ = std::fs::remove_file(&tmp);
        // tocou mesmo assim; só não ficou guardado
        ProxyResult { ok: true, ..Default::default() }
    }
}

fn parse_duration(s: &str) -> Option<f64> {
    let i = s.find("Duration:")?;
    let t = s[i + 9..].trim_start();
    let hms = t.split(',').next()?.trim();
    let p: Vec<f64> = hms.split(':').map(|x| x.parse().unwrap_or(f64::NAN)).collect();
    if p.len() == 3 && p.iter().all(|x| x.is_finite()) {
        Some(p[0] * 3600.0 + p[1] * 60.0 + p[2])
    } else {
        None
    }
}

/// Menor lado do primeiro fluxo de vídeo que o ffmpeg descreve.
fn parse_min_side(s: &str) -> Option<u32> {
    for line in s.lines() {
        if !(line.contains("Stream #") && line.contains("Video:")) {
            continue;
        }
        let v = &line[line.find("Video:")?..];
        for tok in v.split(|c: char| c == ' ' || c == ',') {
            if let Some((a, b)) = tok.split_once('x') {
                if let (Ok(w), Ok(h)) = (a.parse::<u32>(), b.parse::<u32>()) {
                    if (10..=99999).contains(&w) && (10..=99999).contains(&h) {
                        return Some(w.min(h));
                    }
                }
            }
        }
    }
    None
}

async fn video_attempt(bin: &Path, src: &str, height: u32, out: &Path, nv: bool, job: &Job, progress: &(impl Fn(u32) + Send + Sync)) -> ProxyResult {
    let compat = height == 0;
    let t = if compat { 1080 } else { height };
    let tmp = out.with_extension("part.mp4");
    let vf = format!(
        "scale=w='if(gt(iw,ih),-2,min(iw,{t}))':h='if(gt(iw,ih),min(ih,{t}),-2)',scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p"
    );
    let mut c = command(bin);
    c.args(["-hide_banner", "-y", "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-vf", &vf]);
    if nv {
        c.args(["-c:v", "h264_nvenc", "-rc", "vbr", "-cq", if compat { "21" } else { "30" }, "-b:v", "0"]);
    } else {
        c.args(["-c:v", "libx264", "-preset", "veryfast", "-crf", if compat { "20" } else { "28" }]);
    }
    c.args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "-progress", "pipe:1", "-nostats"])
        .arg(&tmp)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let Ok(mut ch) = c.spawn() else { return ProxyResult::err("Não foi possível iniciar o ffmpeg.") };
    let mut out_lines = BufReader::new(ch.stdout.take().unwrap()).lines();
    let mut err_rd = ch.stderr.take().unwrap();
    let mut err_buf = String::new();
    let mut chunk = [0u8; 4096];
    let mut dur = 0.0f64;
    let mut same = false;
    let mut out_done = false;
    let mut err_done = false;
    loop {
        tokio::select! {
            _ = job.kill.notified() => { let _ = ch.start_kill(); break; }
            l = out_lines.next_line(), if !out_done => match l {
                Ok(Some(line)) => {
                    let v = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms="));
                    if let (Some(v), true) = (v, dur > 0.0) {
                        if let Ok(us) = v.trim().parse::<f64>() {
                            progress(((us / 1e6 / dur) * 100.0).round().clamp(0.0, 99.0) as u32);
                        }
                    }
                }
                _ => out_done = true,
            },
            n = err_rd.read(&mut chunk), if !err_done => match n {
                Ok(n) if n > 0 => {
                    err_buf.push_str(&String::from_utf8_lossy(&chunk[..n]));
                    if err_buf.len() > 6000 { let cut = err_buf.len() - 6000; let cut = (cut..err_buf.len()).find(|&i| err_buf.is_char_boundary(i)).unwrap_or(cut); err_buf.drain(..cut); }
                    if dur == 0.0 { if let Some(d) = parse_duration(&err_buf) { dur = d; } }
                    if !same && !compat { if let Some(m) = parse_min_side(&err_buf) { if (m as f64) <= t as f64 * 1.02 { same = true; let _ = ch.start_kill(); } } }
                }
                _ => err_done = true,
            },
            else => break,
        }
        if out_done && err_done {
            break;
        }
    }
    let status = ch.wait().await;
    let drop_tmp = || { let _ = std::fs::remove_file(&tmp); };
    if same {
        drop_tmp();
        return ProxyResult { ok: true, same: true, ..Default::default() };
    }
    if job.cancelled.load(Ordering::SeqCst) {
        drop_tmp();
        return ProxyResult { cancelled: true, ..Default::default() };
    }
    match status {
        Ok(s) if s.success() => {
            if std::fs::rename(&tmp, out).is_ok() {
                ProxyResult { encoder: Some(if nv { "NVIDIA" } else { "CPU" }.into()), ..ProxyResult::done(out) }
            } else {
                drop_tmp();
                ProxyResult::err("Falha ao salvar a cópia.")
            }
        }
        _ => {
            drop_tmp();
            let last = err_buf.trim().lines().last().unwrap_or("").chars().take(120).collect::<String>();
            ProxyResult::err(&format!("O ffmpeg não conseguiu converter este vídeo. {}", last))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_duracao_e_tamanho() {
        let s = "  Duration: 00:01:02.50, start: 0\n  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(tv), 1920x1080 [SAR 1:1], 30 fps\n";
        assert_eq!(parse_duration(s), Some(62.5));
        assert_eq!(parse_min_side(s), Some(1080));
        assert_eq!(parse_min_side("Stream #0:1: Audio: aac, 48000 Hz"), None);
    }

    #[test]
    fn ao_vivo_argumentos_e_audio() {
        assert!(stream_has_audio("  Stream #0:0: Audio: aac (HE-AACv2), 44100 Hz"));
        assert!(!stream_has_audio("  Stream #0:1: Video: hevc (Main), 1080x1920"));
        let a = live_args("C:\\v.mp4", false).join(" ");
        assert!(a.contains("frag_keyframe+empty_moov+default_base_moof") && a.contains("pipe:1") && a.contains("libx264"));
        assert!(!a.contains("0:a:0"));
        assert!(live_args("C:\\v.mp4", true).join(" ").contains("-map 0:a:0"));
    }

    /// Converte de verdade um HEVC curto (precisa do ffmpeg em binaries/).
    #[tokio::test]
    async fn ao_vivo_converte_hevc_em_pedacos_e_guarda() {
        let bin = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries").join("ffmpeg-x86_64-pc-windows-msvc.exe");
        if !bin.exists() { return; }
        std::env::set_var("LY_FFMPEG", &bin);
        let d = std::env::temp_dir().join(format!("lylive{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        let src = d.join("hevc.mp4");
        let st = std::process::Command::new(&bin)
            .args(["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=320x568:d=2", "-f", "lavfi", "-i", "sine=d=2",
                "-c:v", "libx265", "-tag:v", "hvc1", "-c:a", "aac", "-shortest"])
            .arg(&src).status().unwrap();
        if !st.success() { return; } // ffmpeg sem libx265
        let m = ProxyManager::new(d.join("cache"));
        let chunks = std::sync::Mutex::new(Vec::<Vec<u8>>::new());
        let audio = std::sync::Mutex::new(None);
        let r = m.live_video("t".into(), src.to_string_lossy().into(), |a| *audio.lock().unwrap() = Some(a), |b| chunks.lock().unwrap().push(b)).await;
        assert!(r.ok, "{:?}", r.error);
        assert_eq!(*audio.lock().unwrap(), Some(true));
        let all: Vec<u8> = chunks.lock().unwrap().concat();
        assert_eq!(&all[4..8], b"ftyp");
        assert!(all.windows(4).any(|w| w == b"moof"), "precisa ser MP4 fragmentado");
        let cached = r.path.unwrap();
        assert!(Path::new(&cached).exists());
        // segunda vez: vem do cache, sem converter
        let r2 = m.live_video("t".into(), src.to_string_lossy().into(), |_| panic!("não devia converter"), |_| panic!("não devia converter")).await;
        assert!(r2.cached && r2.path.as_deref() == Some(cached.as_str()));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn limpa_cache_pelos_mais_antigos() {
        let d = std::env::temp_dir().join(format!("lyprune{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("a.mp4"), vec![0u8; 100]).unwrap();
        std::thread::sleep(Duration::from_millis(20));
        std::fs::write(d.join("b.mp4"), vec![0u8; 100]).unwrap();
        std::fs::write(d.join("c.part.mp4"), vec![0u8; 10]).unwrap();
        prune(&d, 150);
        assert!(!d.join("a.mp4").exists());
        assert!(d.join("b.mp4").exists());
        assert!(!d.join("c.part.mp4").exists());
        let _ = std::fs::remove_dir_all(&d);
    }
}
