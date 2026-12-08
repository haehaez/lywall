// Cálculo de posição dos tiles. Funções puras (testadas em layout.test.ts).
//  - fill: linhas justificadas que ocupam a parede inteira, sem buracos;
//  - grid: grade uniforme com o número de colunas que menos corta as mídias;
//  - free: posição guardada em cada tile.
import type { Rect } from './types';

export interface Box { x: number; y: number; w: number; h: number }

/** Divide `a` (proporções) em `rows` linhas contíguas com somas o mais parecidas possível. */
export function partition(a: number[], rows: number): number[][] {
  const n = a.length;
  rows = Math.max(1, Math.min(rows, n));
  const pre = [0];
  for (const v of a) pre.push(pre[pre.length - 1] + v);
  const sum = (i: number, j: number) => pre[j] - pre[i];
  const target = pre[n] / rows;
  // cost[k][j] = menor custo para colocar os j primeiros em k linhas
  const INF = Number.POSITIVE_INFINITY;
  const cost: number[][] = Array.from({ length: rows + 1 }, () => new Array(n + 1).fill(INF));
  const cut: number[][] = Array.from({ length: rows + 1 }, () => new Array(n + 1).fill(0));
  cost[0][0] = 0;
  for (let k = 1; k <= rows; k++) {
    for (let j = k; j <= n - (rows - k); j++) {
      for (let i = k - 1; i < j; i++) {
        if (cost[k - 1][i] === INF) continue;
        const d = sum(i, j) - target;
        const c = cost[k - 1][i] + d * d;
        if (c < cost[k][j]) { cost[k][j] = c; cut[k][j] = i; }
      }
    }
  }
  const out: number[][] = [];
  let j = n;
  for (let k = rows; k >= 1; k--) {
    const i = cut[k][j];
    out.unshift(Array.from({ length: j - i }, (_, t) => i + t));
    j = i;
  }
  return out;
}

/**
 * Linhas justificadas que preenchem W×H. Cada linha ocupa a largura toda e a altura das linhas
 * é ajustada para somar H, cortando no máximo 18% de cada mídia. Se precisar mais que isso, as
 * mídias mantêm a proporção e o conjunto fica centralizado. Uma linha só (1–2 mídias) ocupa no
 * máximo meia altura, para não cobrir a parede toda.
 */
export function fillLayout(asp: number[], W: number, H: number, gap = 4): Box[] {
  const n = asp.length;
  if (!n || W <= 0 || H <= 0) return [];
  const a = asp.map((v) => (Number.isFinite(v) && v > 0.05 ? Math.min(20, v) : 16 / 9));
  // escolhe o número de linhas que mais cobre a parede sem cortar demais as mídias
  let best: { boxes: Box[]; score: number } | null = null;
  // 1 ou 2 mídias ficam lado a lado (uma linha), sem tomar a parede toda
  for (let R = 1; R <= (n <= 2 ? 1 : n); R++) {
    const rows = partition(a, R);
    const natural = rows.map((r) => (W - gap * (r.length - 1)) / r.reduce((t, i) => t + a[i], 0));
    const total = natural.reduce((t, h) => t + h, 0);
    const s = (H - gap * (R - 1)) / total;
    if (s <= 0) continue;
    const boxes = placeRows(a, rows, s, W, H, gap);
    const cover = boxes.reduce((t, b) => t + b.w * b.h, 0) / (W * H);
    const score = cover - 0.04 * Math.abs(Math.log(s)) - 0.002 * R;
    if (!best || score > best.score) best = { boxes, score };
    if (s < 0.3) break; // mais linhas só piora
  }
  return best ? best.boxes : a.map(() => ({ x: 0, y: 0, w: W, h: H / n }));
}

function placeRows(a: number[], rows: number[][], s: number, W: number, H: number, gap: number): Box[] {
  const n = a.length;
  const R = rows.length;
  const best = { rows };
  const TOL = 0.18;
  const hScale = clamp(s, 1 - TOL, 1 + TOL); // altura: deformação pequena
  let u = s < 1 - TOL ? s / (1 - TOL) : 1; // conteúdo alto demais: encolhe tudo por igual
  // uma linha só (poucas mídias): não deixa ocupar a parede inteira
  if (R === 1) {
    const r = best.rows[0];
    const sumA = r.reduce((t, i) => t + a[i], 0);
    const h1 = ((W - gap * (r.length - 1)) / sumA) * hScale * u;
    const cap = H * 0.5;
    if (h1 > cap) u *= cap / h1;
  }
  const rowsH = best.rows.map((r) => ((W - gap * (r.length - 1)) / r.reduce((t, i) => t + a[i], 0)) * hScale * u);
  const totalH = rowsH.reduce((t, h) => t + h, 0) + gap * (R - 1);
  const fills = u === 1 && Math.abs(totalH - H) / H < 0.002;
  const out: Box[] = new Array(n);
  let y = fills ? 0 : Math.max(0, (H - totalH) / 2);
  best.rows.forEach((r, ri) => {
    const sumA = r.reduce((t, i) => t + a[i], 0);
    let h = rowsH[ri];
    if (fills && ri === R - 1) h = H - y; // última linha fecha exatamente
    const rowW = (W - gap * (r.length - 1)) * u;
    let x = (W - (rowW + gap * (r.length - 1))) / 2;
    r.forEach((i, k) => {
      let w = (rowW * a[i]) / sumA;
      if (k === r.length - 1 && u === 1) w = W - x;
      out[i] = { x, y, w, h };
      x += w + gap;
    });
    y += h + gap;
  });
  return out;
}

/** Grade uniforme: escolhe o número de colunas que menos corta as mídias. */
export function gridLayout(asp: number[], W: number, H: number, gap = 4): Box[] {
  const n = asp.length;
  if (!n || W <= 0 || H <= 0) return [];
  let bestC = 1, bestCost = Infinity;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c);
    const cw = (W - gap * (c - 1)) / c, ch = (H - gap * (r - 1)) / r;
    if (cw <= 0 || ch <= 0) continue;
    const cell = cw / ch;
    let cost = 0;
    for (const v of asp) cost += Math.log(cell / (v > 0 ? v : 16 / 9)) ** 2;
    cost += (c * r - n) * 0.6; // células vazias
    if (cost < bestCost) { bestCost = cost; bestC = c; }
  }
  const c = bestC, r = Math.ceil(n / c);
  const cw = (W - gap * (c - 1)) / c, ch = (H - gap * (r - 1)) / r;
  return asp.map((_, i) => {
    const row = Math.floor(i / c), col = i % c;
    // última linha incompleta fica centralizada
    const inRow = row === r - 1 ? n - row * c : c;
    const off = ((c - inRow) * (cw + gap)) / 2;
    return { x: off + col * (cw + gap), y: row * (ch + gap), w: cw, h: ch };
  });
}

/**
 * Área da parede dentro da janela. Sem formato fixo, ocupa tudo; com formato (largura/altura, na sala),
 * fica o maior retângulo desse formato, centralizado.
 */
export function stageBox(W: number, H: number, aspect: number | null): Box {
  if (!aspect || !(aspect > 0) || !W || !H) return { x: 0, y: 0, w: W, h: H };
  const w = Math.min(W, H * aspect), h = w / aspect;
  return { x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w: Math.round(w), h: Math.round(h) };
}

export const toBox = (r: Rect, W: number, H: number): Box => ({ x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H });
/** Limites da parede infinita (em frações do quadro base). */
export const FAR = 50, BIG = 20;
/** `free`: parede infinita (posição em qualquer lugar); senão preso ao quadro. */
export const toRect = (b: Box, W: number, H: number, free = false): Rect => free
  ? { x: clamp(b.x / W, -FAR, FAR), y: clamp(b.y / H, -FAR, FAR), w: clamp(b.w / W, 0.02, BIG), h: clamp(b.h / H, 0.02, BIG) }
  : { x: clamp(b.x / W, 0, 1), y: clamp(b.y / H, 0, 1), w: clamp(b.w / W, 0.02, 1), h: clamp(b.h / H, 0.02, 1) };
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Posição inicial de uma caixa nova no modo livre: o maior espaço livre aproximado. */
export function freeSpot(taken: Rect[], w: number, h: number, area: Rect = { x: 0, y: 0, w: 1, h: 1 }): Rect {
  // tamanho fixo na parede; procura dentro do pedaço visível (`area`)
  const step = Math.max(0.01, Math.min(area.w, area.h) * 0.05);
  let best: Rect = { x: area.x + area.w / 2 - w / 2, y: area.y + area.h / 2 - h / 2, w, h }, bestOv = Infinity;
  for (let y = area.y; y + h <= area.y + area.h + 1e-4; y += step) {
    for (let x = area.x; x + w <= area.x + area.w + 1e-4; x += step) {
      let ov = 0;
      for (const t of taken) {
        const ix = Math.max(0, Math.min(x + w, t.x + t.w) - Math.max(x, t.x));
        const iy = Math.max(0, Math.min(y + h, t.y + t.h) - Math.max(y, t.y));
        ov += ix * iy;
      }
      if (ov < bestOv - 1e-9) { bestOv = ov; best = { x, y, w, h }; }
    }
  }
  return best;
}

/**
 * Caixa no formato da mídia: altura ~45% da parede, largura pela proporção (máx. 50% da parede),
 * mantendo o canto de cima à esquerda e sem sair da parede. Tudo em frações da parede.
 */
export function fitRect(r: Rect, asp: number, W: number, H: number): Rect {
  if (!(asp > 0) || !W || !H) return r;
  let h = H * 0.45, w = h * asp;
  if (w > W * 0.5) { w = W * 0.5; h = w / asp; }
  const fw = w / W, fh = h / H;
  // parede infinita: só segura no quadro se a caixa nasceu dentro dele
  const inFrame = r.x >= 0 && r.y >= 0 && r.x <= 1 && r.y <= 1;
  return inFrame ? { x: Math.min(r.x, 1 - fw), y: Math.min(r.y, 1 - fh), w: fw, h: fh } : { x: r.x, y: r.y, w: fw, h: fh };
}
