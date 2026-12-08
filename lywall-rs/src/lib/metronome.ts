// Metrônomo e modo música. Sem dependência de interface:
// o painel lê `state()` e chama start/stop; o visualizador usa `queue` e `now()`.

export type MetMode = 'const' | 'up' | 'down' | 'waves' | 'levels' | 'edge' | 'song';
export interface MetParams {
  mode: MetMode; bpm: number; lo: number; hi: number; ramp: number; per: number; lv: string;
  dmin: number; dmax: number; base: number; peak: number; pkmin: number; pkmax: number; gmin: number; gmax: number;
  total: number; accent: number; sound: 'click' | 'wood' | 'bip' | 'tambor'; vol: number; view: 'pista' | 'pulso' | 'off';
  mult: number; songClick: boolean; clickVol: number; songVol: number; offset: number;
}
export const MET_DEF: MetParams = {
  mode: 'const', bpm: 120, lo: 60, hi: 180, ramp: 5, per: 60, lv: '50, 120, 180, 330', dmin: 20, dmax: 60, base: 90, peak: 220,
  pkmin: 8, pkmax: 20, gmin: 30, gmax: 90, total: 0, accent: 4, sound: 'click', vol: 0.6, view: 'pista', mult: 1,
  songClick: true, clickVol: 0.5, songVol: 0.8, offset: 0,
};
export const MET_MODE: Record<MetMode, string> = {
  const: 'Constante', up: 'Crescente', down: 'Decrescente', waves: 'Ondas', levels: 'Níveis aleatórios', edge: 'Edge (rajadas)', song: 'Seguir música',
};
export const MET_HINT: Record<MetMode, string> = {
  const: 'Batida fixa. Use Tap para marcar o ritmo de uma música que você está ouvindo.',
  up: 'A velocidade sobe aos poucos do BPM mínimo ao máximo e depois se mantém.',
  down: 'A velocidade desce aos poucos do BPM máximo ao mínimo e depois se mantém.',
  waves: 'A velocidade sobe e desce em ondas entre o mínimo e o máximo.',
  levels: 'Trechos aleatórios em velocidades diferentes, com trocas bruscas, como num desafio.',
  edge: 'Ritmo base com rajadas rápidas e curtas, em intervalos aleatórios.',
  song: 'Acompanha as batidas de uma música em arquivo (mp3, wav, ogg, m4a...).',
};
const LAG = -0.01; // compensação (s) do atraso do detector de batidas

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const num = (v: unknown, d: number) => (v !== '' && v !== null && Number.isFinite(+(v as number)) ? +(v as number) : d);
export const fmt = (s: number) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

/** Mantém só chaves conhecidas e do tipo certo. */
export function sanitize(s: unknown): MetParams {
  const p: MetParams = { ...MET_DEF };
  if (s && typeof s === 'object') {
    for (const k of Object.keys(MET_DEF) as (keyof MetParams)[]) {
      const v = (s as Record<string, unknown>)[k];
      if (typeof v === typeof MET_DEF[k]) (p as unknown as Record<string, unknown>)[k] = v;
    }
  }
  if (!(p.mode in MET_MODE)) p.mode = 'const';
  return p;
}

interface Seg { t0: number; t1: number; k: 'hold' | 'ramp' | 'sine'; a: number; b?: number; P?: number; peak?: boolean }

/** Programa de andamento: trechos gerados sob demanda. */
export function program(p: MetParams, rand: () => number = Math.random) {
  const rnd = (a: number, b: number) => a + rand() * Math.max(0, b - a);
  const B = (v: unknown) => clamp(num(v, 120), 20, 480);
  const levels = String(p.lv).split(/[^0-9.]+/).map(Number).filter((n) => n >= 20 && n <= 480);
  if (!levels.length) levels.push(120);
  const dmin = Math.max(3, num(p.dmin, 20)), dmax = Math.max(dmin, num(p.dmax, 60));
  const gmin = Math.max(3, num(p.gmin, 30)), gmax = Math.max(gmin, num(p.gmax, 90));
  const pmin = Math.max(2, num(p.pkmin, 8)), pmax = Math.max(pmin, num(p.pkmax, 20));
  const segs: Seg[] = [];
  let ci = 0;
  const gen = (): Seg | null => {
    const last = segs[segs.length - 1], t0 = last ? last.t1 : 0;
    switch (p.mode) {
      case 'up': case 'down': {
        if (last && last.k === 'hold') return null;
        if (last) return { t0, t1: Infinity, k: 'hold', a: last.b! };
        const up = p.mode === 'up', lo = B(p.lo), hi = B(p.hi);
        return { t0, t1: t0 + Math.max(5, num(p.ramp, 5) * 60), k: 'ramp', a: up ? lo : hi, b: up ? hi : lo };
      }
      case 'waves':
        return last ? null : { t0, t1: Infinity, k: 'sine', a: B(Math.min(p.lo, p.hi)), b: B(Math.max(p.lo, p.hi)), P: Math.max(4, num(p.per, 60)) };
      case 'levels': {
        let l: number;
        do { l = levels[Math.floor(rand() * levels.length)]; } while (levels.length > 1 && last && B(l) === last.a);
        return { t0, t1: t0 + rnd(dmin, dmax), k: 'hold', a: B(l) };
      }
      case 'edge':
        if (!last || last.peak) return { t0, t1: t0 + rnd(gmin, gmax), k: 'hold', a: B(p.base), peak: false };
        return { t0, t1: t0 + rnd(pmin, pmax), k: 'hold', a: B(p.peak), peak: true };
      default:
        return last ? null : { t0, t1: Infinity, k: 'hold', a: B(p.bpm) };
    }
  };
  const ensure = (t: number) => { while (!segs.length || segs[segs.length - 1].t1 <= t) { const s = gen(); if (!s) break; segs.push(s); } };
  const val = (s: Seg, t: number) =>
    s.k === 'hold' ? s.a
      : s.k === 'ramp' ? s.a + (s.b! - s.a) * clamp((t - s.t0) / (s.t1 - s.t0), 0, 1)
        : (s.a + s.b!) / 2 - ((s.b! - s.a) / 2) * Math.cos((2 * Math.PI * (t - s.t0)) / s.P!);
  const seg = (t: number) => {
    ensure(t);
    while (ci < segs.length - 1 && segs[ci].t1 <= t) ci++;
    while (ci > 0 && segs[ci].t0 > t) ci--;
    return segs[ci];
  };
  return {
    bpmAt: (t: number) => val(seg(t), t),
    info: (t: number) => { const s = seg(t); return { bpm: val(s, t), left: s.t1 - t, peak: !!s.peak, k: s.k }; },
  };
}

export interface Beat { id: number; t: number; accent: boolean; bpm: number; s: boolean }
export interface Song { name: string; buf: AudioBuffer; beats: number[]; bpm: number }

export class Metronome {
  p: MetParams = { ...MET_DEF };
  ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private songGain: GainNode | null = null;
  private cg: GainNode | null = null;
  running = false;
  queue: Beat[] = [];
  song: Song | null = null;
  private timer = 0;
  private seq = 0;
  private endAt = 0;
  private t0 = 0;
  private nextT = 0;
  private idx = 0;
  private total = Infinity;
  private prog: ReturnType<typeof program> | null = null;
  private sg: { beats: number[]; i: number; t0: number } | null = null;
  private src: AudioBufferSourceNode | null = null;
  /** chamado quando para sozinho (fim da música, tempo total) */
  onStop: (msg: string) => void = () => {};

  private audio(): AudioContext | null {
    if (!this.ac) {
      try { this.ac = new AudioContext(); } catch { return null; }
      this.master = this.ac.createGain(); this.master.connect(this.ac.destination);
      this.songGain = this.ac.createGain(); this.songGain.connect(this.ac.destination);
    }
    if (this.ac.state === 'suspended') this.ac.resume();
    return this.ac;
  }

  latency() { const ac = this.ac; return clamp((ac && (ac.outputLatency || ac.baseLatency)) || 0, 0, 0.25); }
  now() { return this.ac ? this.ac.currentTime - this.latency() : 0; }

  private click(t: number, accent: boolean, bpm: number, vol: number) {
    const ac = this.ac!, p = this.p, o = ac.createOscillator(), g = ac.createGain();
    const len = Math.min(0.09, (0.5 * 60) / Math.max(30, bpm));
    const base = { click: 1000, wood: 800, bip: 660, tambor: 140 }[p.sound] || 1000, f = base * (accent ? 1.5 : 1);
    o.type = p.sound === 'click' ? 'square' : p.sound === 'wood' ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f, t);
    if (p.sound === 'wood' || p.sound === 'tambor') o.frequency.exponentialRampToValueAtTime(f * 0.5, t + len);
    const v = Math.max(0.0002, (accent ? 1 : 0.7) * vol * (p.sound === 'click' ? 0.45 : 1));
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(this.cg || this.master!); o.start(t); o.stop(t + len + 0.02);
  }

  private fill(now: number) {
    const horizon = now + 2.7, p = this.p;
    if (p.mode === 'song') {
      const S = this.sg; if (!S) return;
      while (S.i < S.beats.length) {
        const bt = S.t0 + S.beats[S.i] + p.offset / 1000;
        if (bt > horizon) break;
        const lo = Math.max(0, S.i - 2), hi = Math.min(S.beats.length - 1, S.i + 3);
        const loc = hi > lo ? (60 * (hi - lo)) / (S.beats[hi] - S.beats[lo]) : 120;
        this.queue.push({ id: this.seq++, t: bt, accent: p.accent > 1 && S.i % p.accent === 0, bpm: clamp(loc, 20, 480), s: false });
        S.i++;
      }
      return;
    }
    while (this.nextT < horizon && !this.endAt) {
      const rel = this.nextT - this.t0;
      if (rel >= this.total) { this.endAt = this.nextT; break; }
      const bpm = this.prog!.bpmAt(rel);
      this.queue.push({ id: this.seq++, t: this.nextT, accent: p.accent > 1 && this.idx % p.accent === 0, bpm, s: false });
      this.idx++; this.nextT += 60 / bpm;
    }
  }

  private tick = () => {
    if (!this.running || !this.ac) return;
    const now = this.ac.currentTime, p = this.p;
    this.fill(now);
    const clickOn = p.mode !== 'song' || p.songClick, vol = p.mode === 'song' ? p.clickVol : p.vol;
    for (const it of this.queue) {
      if (it.s || it.t > now + 0.35) continue;
      it.s = true;
      if (it.t >= now - 0.04 && clickOn) this.click(Math.max(it.t, now), it.accent, it.bpm, vol);
    }
    while (this.queue.length && this.queue[0].t < now - 1.5) this.queue.shift();
    if (this.endAt && now > this.endAt + 0.4) this.stop('Tempo total concluído.');
  };

  /** Devolve um texto de erro, ou '' se começou. */
  start(): string {
    const ac = this.audio(); if (!ac) return 'Não foi possível tocar áudio.';
    const p = this.p;
    if (p.mode === 'song' && !(this.song && this.song.beats.length)) return 'Escolha uma música primeiro.';
    if (this.running) this.stop();
    this.running = true; this.queue.length = 0; this.endAt = 0; this.seq = 0; this.sg = null; this.src = null;
    this.cg = ac.createGain(); this.cg.connect(this.master!);
    const t0 = ac.currentTime + 0.2;
    if (p.mode === 'song') {
      let b = this.song!.beats;
      if (p.mult === 0.5) b = b.filter((_, i) => i % 2 === 0);
      else if (p.mult === 2) { const o: number[] = []; for (let i = 0; i < b.length; i++) { o.push(b[i]); if (i + 1 < b.length) o.push((b[i] + b[i + 1]) / 2); } b = o; }
      this.sg = { beats: b, i: 0, t0 };
      this.playSong(t0, 0);
    } else {
      this.prog = program(p); this.t0 = t0; this.nextT = t0; this.idx = 0; this.total = p.total > 0 ? p.total * 60 : Infinity;
    }
    this.timer = window.setInterval(this.tick, 40); this.tick();
    return '';
  }

  private playSong(at: number, offset: number) {
    const ac = this.ac!;
    const src = ac.createBufferSource(); src.buffer = this.song!.buf; this.songGain!.gain.value = this.p.songVol; src.connect(this.songGain!);
    src.onended = () => { if (this.src === src) this.stop('A música terminou.'); };
    src.start(at, offset); this.src = src;
  }

  stop(msg?: string) {
    if (!this.running) return;
    this.running = false; clearInterval(this.timer);
    if (this.src) { const s = this.src; this.src = null; s.onended = null; try { s.stop(); } catch {} try { s.disconnect(); } catch {} }
    if (this.cg) { try { this.cg.disconnect(); } catch {} this.cg = null; }
    this.queue.length = 0; this.endAt = 0;
    if (msg) this.onStop(msg);
  }

  seek(sec: number) {
    if (!this.running || this.p.mode !== 'song' || !this.sg || !this.song || !this.ac) return;
    const S = this.sg; sec = clamp(sec, 0, Math.max(0, this.song.buf.duration - 0.5));
    const old = this.src; this.src = null;
    if (old) { old.onended = null; try { old.stop(); } catch {} try { old.disconnect(); } catch {} }
    const t = this.ac.currentTime + 0.1; S.t0 = t - sec; S.i = 0;
    while (S.i < S.beats.length && S.beats[S.i] < sec) S.i++;
    this.queue.length = 0;
    this.playSong(t, sec);
  }

  /** Recomeça o programa (mudou BPM, faixa etc.) sem parar o som. */
  restartProgram() {
    if (!this.running || !this.ac || this.p.mode === 'song') return;
    const now = this.ac.currentTime;
    this.queue = this.queue.filter((it) => it.s || it.t < now);
    this.prog = program(this.p); this.t0 = now + 0.1; this.nextT = this.t0; this.idx = 0; this.endAt = 0;
    this.total = this.p.total > 0 ? this.p.total * 60 : Infinity;
  }

  setSongVol(v: number) { if (this.songGain) this.songGain.gain.value = v; }

  curBpm(now = this.now()) {
    let cur: Beat | null = null;
    for (const it of this.queue) { if (it.t <= now + 0.05) cur = it; else break; }
    return cur ? cur.bpm : this.queue[0] ? this.queue[0].bpm : 0;
  }

  /** Texto de estado ("120 BPM · muda em 12 s"). */
  status(): string {
    if (!this.running || !this.ac) return this.p.mode === 'song' && this.song ? 'Pronto' : 'Parado';
    const now = this.ac.currentTime;
    if (this.p.mode === 'song' && this.sg && this.song) return Math.round(this.curBpm(now)) + ' BPM · ' + fmt(now - this.sg.t0) + ' / ' + fmt(this.song.buf.duration);
    const i = this.prog!.info(Math.max(0, now - this.t0));
    return Math.round(i.bpm) + ' BPM' + (isFinite(i.left) ? ' · muda em ' + Math.ceil(i.left) + ' s' : '') + (isFinite(this.total) ? ' · restam ' + fmt(this.total - (now - this.t0)) : '');
  }

  isPeak() { return this.running && this.p.mode === 'edge' && !!this.prog && this.prog.info(Math.max(0, this.now() - this.t0)).peak; }
  songPos() { return this.sg && this.song ? { pos: clamp(this.now() - this.sg.t0, 0, this.song.buf.duration), dur: this.song.buf.duration } : null; }

  async loadSong(file: File, progress: (f: number) => void): Promise<string> {
    if (file.size > 40 * 1024 * 1024) return 'Arquivo grande demais (máx. 40 MB).';
    const ac = this.audio(); if (!ac) return 'Não foi possível tocar áudio.';
    let buf: AudioBuffer;
    try { buf = await ac.decodeAudioData(await file.arrayBuffer()); } catch { return 'Não consegui ler esse áudio.'; }
    if (buf.duration > 900) return 'Música longa demais (máx. 15 min).';
    let r;
    try { r = await analyzePCM(buf.getChannelData(0), buf.numberOfChannels > 1 ? buf.getChannelData(1) : null, buf.sampleRate, progress); }
    catch { return 'A análise falhou.'; }
    if (!r.beats.length) return 'Não encontrei batidas claras nessa música.';
    if (this.running) this.stop();
    this.song = { name: file.name, buf, beats: r.beats, bpm: r.bpm };
    return '';
  }
}

/** Análise de batidas de uma música (sem rede, tudo local): fluxo espectral + programação dinâmica (Ellis). */
export async function analyzePCM(ch0: Float32Array, ch1: Float32Array | null, sr: number, progress?: (f: number) => void) {
  const yieldUi = () => new Promise((r) => setTimeout(r, 0));
  const D = Math.max(1, Math.round(sr / 12000)), sr2 = sr / D, n = Math.floor(ch0.length / D), x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; const b = i * D; for (let k = 0; k < D; k++) s += ch1 ? (ch0[b + k] + ch1[b + k]) * 0.5 : ch0[b + k]; x[i] = s / D; }
  const N = 512, HOP = 128, frames = Math.max(0, Math.floor((n - N) / HOP) + 1);
  if (frames < 400) return { beats: [] as number[], bpm: 0 };
  const win = new Float32Array(N), cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2), rev = new Uint16Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = -Math.sin((2 * Math.PI * i) / N); }
  for (let i = 0; i < N; i++) { let r = 0, v = i; for (let b = 0; b < 9; b++) { r = (r << 1) | (v & 1); v >>= 1; } rev[i] = r; }
  const re = new Float32Array(N), im = new Float32Array(N);
  const fft = () => {
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let i = 0; i < N; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, tr = re[b] * cosT[k] - im[b] * sinT[k], ti = re[b] * sinT[k] + im[b] * cosT[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  };
  const bins = Math.min(N / 2 - 1, Math.floor(4000 / (sr2 / N)));
  const prev = new Float32Array(bins + 1), env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const o = f * HOP;
    for (let i = 0; i < N; i++) { re[rev[i]] = x[o + i] * win[i]; im[rev[i]] = 0; }
    fft();
    let flux = 0;
    for (let k = 1; k <= bins; k++) { const m = Math.log(1 + 60 * Math.sqrt(re[k] * re[k] + im[k] * im[k])), d = m - prev[k]; if (d > 0) flux += d; prev[k] = m; }
    env[f] = flux;
    if (f % 500 === 499) { progress?.((0.8 * f) / frames); await yieldUi(); }
  }
  const fr = sr2 / HOP, mw = Math.max(3, Math.round(0.4 * fr));
  const cs = new Float64Array(frames + 1); for (let i = 0; i < frames; i++) cs[i + 1] = cs[i] + env[i];
  const o2 = new Float32Array(frames); let sum = 0, sum2 = 0;
  for (let i = 0; i < frames; i++) { const a = Math.max(0, i - mw), b = Math.min(frames, i + mw + 1), mean = (cs[b] - cs[a]) / (b - a), v = Math.max(0, env[i] - mean); o2[i] = v; sum += v; sum2 += v * v; }
  const mu = sum / frames, sd = Math.sqrt(Math.max(1e-9, sum2 / frames - mu * mu));
  for (let i = 0; i < frames; i++) o2[i] /= sd;
  const WLEN = Math.round(8 * fr), WHOP = Math.round(2 * fr), minL = Math.floor((fr * 60) / 200), maxL = Math.ceil((fr * 60) / 55);
  const per: number[] = [], cent: number[] = [];
  for (let s = 0; ; s += WHOP) {
    const e = Math.min(frames, s + WLEN), A = new Float32Array(maxL * 2 + 2);
    for (let L = minL; L <= maxL * 2 && L < e - s - 10; L++) { let acc = 0; for (let i = s; i + L < e; i++) acc += o2[i] * o2[i + L]; A[L] = acc / (e - s - L); }
    let bestL = minL, bestS = -1;
    for (let L = minL; L <= maxL; L++) {
      const bpm = (60 * fr) / L, prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 118), 2));
      const sc = (A[L] + 0.5 * A[2 * L] + 0.25 * (A[Math.round(L / 2)] || 0)) * prior;
      if (sc > bestS) { bestS = sc; bestL = L; }
    }
    let lag = bestL;
    if (bestL > minL && bestL < maxL) { const a = A[bestL - 1], b = A[bestL], c = A[bestL + 1], d = a - 2 * b + c; if (d < 0) lag = bestL + (0.5 * (a - c)) / d; }
    per.push(lag); cent.push(s + (e - s) / 2);
    if (s + WLEN >= frames) break;
  }
  const med = per.map((_, i) => [per[Math.max(0, i - 1)], per[i], per[Math.min(per.length - 1, i + 1)]].sort((p, q) => p - q)[1]);
  const P = new Float32Array(frames); let wi = 0;
  for (let f = 0; f < frames; f++) {
    while (wi < cent.length - 2 && cent[wi + 1] < f) wi++;
    const w1 = Math.min(wi + 1, cent.length - 1), c0 = cent[wi], c1 = cent[w1], u = c1 > c0 ? clamp((f - c0) / (c1 - c0), 0, 1) : 0;
    P[f] = med[wi] * (1 - u) + med[w1] * u;
  }
  const C = new Float32Array(frames), Bk = new Int32Array(frames).fill(-1), LAM = 300;
  for (let i = 0; i < frames; i++) {
    const p = P[i], lo = Math.max(0, i - Math.ceil(2 * p)), hi = i - Math.max(1, Math.floor(p / 2));
    let bs = -Infinity, bj = -1;
    for (let j = lo; j <= hi; j++) { const r = Math.log((i - j) / p), v = C[j] - LAM * r * r; if (v > bs) { bs = v; bj = j; } }
    if (bj >= 0 && bs > 0) { C[i] = o2[i] + bs; Bk[i] = bj; } else C[i] = o2[i];
    if (i % 3000 === 2999) { progress?.(0.8 + (0.2 * i) / frames); await yieldUi(); }
  }
  let end = frames - 1, bv = -1;
  for (let i = Math.max(0, frames - Math.ceil(2 * P[frames - 1]) - 1); i < frames; i++) if (C[i] > bv) { bv = C[i]; end = i; }
  const bf: number[] = [];
  for (let i = end; i >= 0; i = Bk[i]) { bf.push(i); if (Bk[i] < 0) break; }
  bf.reverse();
  const beats: number[] = [];
  for (const f of bf) {
    const m = Math.max(o2[Math.max(0, f - 1)], o2[f], o2[Math.min(frames - 1, f + 1)]);
    if (m > 0.1) beats.push(Math.max(0, (f * HOP + N / 2) / sr2 - LAG));
  }
  return { beats, bpm: beats.length > 1 ? (60 * (beats.length - 1)) / (beats[beats.length - 1] - beats[0]) : 0 };
}
