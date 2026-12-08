// Geometria da linha "minhoca" (caixa de texto -> vídeo/imagem). Funções puras.
export interface R { l: number; t: number; w: number; h: number }
export interface P { x: number; y: number; vx?: number; vy?: number }
export const N = 7;

const lim = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const center = (r: R) => ({ x: r.l + r.w / 2, y: r.t + r.h / 2 });
/** distância entre as bordas de dois retângulos (0 se encostam ou se sobrepõem) */
export const gapOf = (a: R, b: R) =>
  Math.hypot(Math.max(0, b.l - (a.l + a.w), a.l - (b.l + b.w)), Math.max(0, b.t - (a.t + a.h), a.t - (b.t + b.h)));

/** alvo mais perto da caixa: menor distância entre bordas; empate decidido pelo centro */
export function nearest<T extends { r: R }>(box: R, cands: T[]): T | null {
  let best: T | null = null, bd = Infinity;
  const cb = center(box);
  for (const c of cands) {
    const cc = center(c.r), d = gapOf(box, c.r) + Math.hypot(cb.x - cc.x, cb.y - cc.y) * 1e-3;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

/** início (na borda da caixa, virado para o alvo) e fim (dentro do alvo). null = não dá para ligar */
export function anchors(B: R, T: R, inset = 12) {
  const cb = center(B), ins = Math.min(inset, T.w / 2, T.h / 2);
  const ex = lim(cb.x, T.l + ins, T.l + T.w - ins), ey = lim(cb.y, T.t + ins, T.t + T.h - ins);
  const dx = ex - cb.x, dy = ey - cb.y, len = Math.hypot(dx, dy);
  if (len < 1) return null;
  const s = Math.min(dx ? B.w / 2 / Math.abs(dx) : Infinity, dy ? B.h / 2 / Math.abs(dy) : Infinity);
  if (s >= 1) return null;
  const k = s + 4 / len, sx = cb.x + dx * k, sy = cb.y + dy * k;
  if (Math.hypot(ex - sx, ey - sy) < 14) return null;
  return { s: { x: sx, y: sy }, e: { x: ex, y: ey } };
}

/** posição "de casa" de cada ponto: arco suave + ondulação que some nas pontas */
export function homes(a: { s: P; e: P }, side: number, time: number, amp: number): P[] {
  const dx = a.e.x - a.s.x, dy = a.e.y - a.s.y, len = Math.hypot(dx, dy) || 1, px = -dy / len, py = dx / len;
  const bow = Math.min(40, len * 0.12) * side, out: P[] = [];
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1), env = Math.sin(Math.PI * u), off = bow * env + amp * env * Math.sin(time * 0.0022 + u * 5.5);
    out.push({ x: a.s.x + dx * u + px * off, y: a.s.y + dy * u + py * off });
  }
  return out;
}

/** um passo da mola: as pontas ficam grudadas, o meio segue com atraso elástico */
export function step(pts: P[], hs: P[], f: number) {
  const K = 0.12 * f, D = Math.pow(0.8, f);
  pts.forEach((p, i) => {
    const h = hs[i];
    if (i === 0 || i === hs.length - 1) { p.x = h.x; p.y = h.y; p.vx = p.vy = 0; return; }
    p.vx = ((p.vx || 0) + (h.x - p.x) * K) * D; p.vy = ((p.vy || 0) + (h.y - p.y) * K) * D;
    p.x += p.vx * f; p.y += p.vy * f;
  });
}

export const r1 = (n: number) => Math.round(n * 10) / 10;

/** curva suave por todos os pontos (Catmull-Rom em Bézier) */
export function pathD(p: P[]) {
  let d = 'M' + r1(p[0].x) + ' ' + r1(p[0].y);
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] || p[i], a = p[i], b = p[i + 1], p3 = p[i + 2] || b;
    d += ' C' + r1(a.x + (b.x - p0.x) / 6) + ' ' + r1(a.y + (b.y - p0.y) / 6) + ' ' + r1(b.x - (p3.x - a.x) / 6) + ' ' + r1(b.y - (p3.y - a.y) / 6) + ' ' + r1(b.x) + ' ' + r1(b.y);
  }
  return d;
}

/** nascimento de uma partícula: 6 px para dentro da borda, indo para fora */
export function spawnAt(w: number, h: number, rnd: () => number) {
  const per = 2 * (w + h), q = rnd() * per, ins = 6, j = (rnd() - 0.5) * 0.8;
  if (q < w) return { x: q, y: ins, nx: j, ny: -1 };
  if (q < w + h) return { x: w - ins, y: q - w, nx: 1, ny: j };
  if (q < 2 * w + h) return { x: q - w - h, y: h - ins, nx: j, ny: 1 };
  return { x: ins, y: q - 2 * w - h, nx: -1, ny: j };
}
