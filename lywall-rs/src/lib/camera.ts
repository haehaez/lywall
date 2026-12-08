// Parede infinita (modo Livre): câmera de cada pessoa (não vai para a sala).
// As posições dos tiles continuam em frações do quadro base (W×H), mas podem passar de 0..1.
import type { Rect } from './types';

export interface Cam { x: number; y: number; z: number }
export const CAM0: Cam = { x: 0, y: 0, z: 1 };
export const Z_MIN = 0.1, Z_MAX = 4;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const isHome = (c: Cam) => Math.abs(c.x) < 0.5 && Math.abs(c.y) < 0.5 && Math.abs(c.z - 1) < 1e-3;

/** Pedaço da parede que aparece na tela, em frações do quadro base. */
export function viewRect(c: Cam, W: number, H: number): Rect {
  if (!W || !H) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: -c.x / c.z / W || 0, y: -c.y / c.z / H || 0, w: 1 / c.z, h: 1 / c.z };
}

/** Aproxima/afasta mantendo parado o ponto (px, py) da tela. */
export function zoomAt(c: Cam, k: number, px: number, py: number): Cam {
  const z = clamp(c.z * k, Z_MIN, Z_MAX);
  const r = z / c.z;
  return { x: px - (px - c.x) * r, y: py - (py - c.y) * r, z };
}

/** Caixa que envolve todos os retângulos (null se não houver nenhum). */
export function bounds(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Câmera que mostra todos os retângulos com uma margem (sem passar de 100%). */
export function fitAll(rects: Rect[], W: number, H: number, margin = 0.06): Cam {
  const b = bounds(rects);
  if (!b || !W || !H) return { ...CAM0 };
  const bw = b.w * W, bh = b.h * H;
  const z = clamp(Math.min((W * (1 - 2 * margin)) / Math.max(1, bw), (H * (1 - 2 * margin)) / Math.max(1, bh), 1), Z_MIN, Z_MAX);
  const cx = (b.x + b.w / 2) * W, cy = (b.y + b.h / 2) * H;
  return { x: W / 2 - cx * z, y: H / 2 - cy * z, z };
}

/** Coloca a câmera centrada no ponto (fx, fy) da parede (frações), mantendo o zoom. */
export const centerOn = (c: Cam, fx: number, fy: number, W: number, H: number): Cam =>
  ({ x: W / 2 - fx * W * c.z, y: H / 2 - fy * H * c.z, z: c.z });
