import { describe, expect, it } from 'vitest';
import { fillLayout, freeSpot, gridLayout, partition } from './layout';

const W = 1400, H = 820, G = 4;
/** nenhum par de caixas se sobrepõe */
const noOverlap = (b: { x: number; y: number; w: number; h: number }[]) => {
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
    const ix = Math.min(b[i].x + b[i].w, b[j].x + b[j].w) - Math.max(b[i].x, b[j].x);
    const iy = Math.min(b[i].y + b[i].h, b[j].y + b[j].h) - Math.max(b[i].y, b[j].y);
    if (ix > 0.5 && iy > 0.5) return false;
  }
  return true;
};
const area = (b: { w: number; h: number }[]) => b.reduce((t, x) => t + x.w * x.h, 0);

describe('partition', () => {
  it('divide em linhas contíguas equilibradas', () => {
    expect(partition([1, 1, 1, 1], 2)).toEqual([[0, 1], [2, 3]]);
    expect(partition([3, 1, 1, 1], 2)).toEqual([[0], [1, 2, 3]]);
    expect(partition([1, 2], 5)).toEqual([[0], [1]]);
  });
});

describe('fillLayout (preencher, sem buracos)', () => {
  it('as 6 mídias do app antigo ocupam a parede inteira', () => {
    const asp = [1280 / 720, 720 / 1280, 1, 1920 / 1080, 800 / 1200, 1000 / 700];
    const b = fillLayout(asp, W, H, G);
    expect(b).toHaveLength(6);
    expect(noOverlap(b)).toBe(true);
    // cada linha vai de 0 a W e a última termina em H: só sobram os vãos entre tiles
    for (const x of b) { expect(x.x).toBeGreaterThanOrEqual(-0.01); expect(x.x + x.w).toBeLessThanOrEqual(W + 0.01); }
    expect(Math.max(...b.map((x) => x.y + x.h))).toBeCloseTo(H, 3);
    expect(area(b) / (W * H)).toBeGreaterThan(0.97);
  });
  it('quanto mais mídia, a deformação continua pequena', () => {
    for (const n of [3, 5, 9, 16, 30]) {
      const asp = Array.from({ length: n }, (_, i) => [16 / 9, 9 / 16, 4 / 3, 1][i % 4]);
      const b = fillLayout(asp, W, H, G);
      expect(noOverlap(b)).toBe(true);
      // poucas mídias de formatos bem diferentes deixam sobra (sem cortar demais); muitas fecham a parede
      expect(area(b) / (W * H)).toBeGreaterThan(n < 5 ? 0.6 : 0.85);
      // nenhuma caixa minúscula
      for (const x of b) { expect(x.w).toBeGreaterThan(20); expect(x.h).toBeGreaterThan(20); }
    }
  });
  it('nunca corta mais que 18% da mídia', () => {
    for (const n of [1, 2, 3, 4, 6, 9, 16]) {
      const asp = Array.from({ length: n }, (_, i) => [16 / 9, 9 / 16, 4 / 3, 1, 1.4][i % 5]);
      fillLayout(asp, W, H, G).forEach((b, i) => {
        expect(Math.abs(Math.log(b.w / b.h / asp[i]))).toBeLessThan(Math.log(1 / 0.82) + 0.01);
      });
    }
  });
  it('uma ou duas mídias não cobrem a parede toda: ficam no centro, com no máximo meia altura', () => {
    for (const asp of [[1.4], [9 / 16], [16 / 9, 4 / 3]]) {
      const b = fillLayout(asp, W, H, G);
      expect(noOverlap(b)).toBe(true);
      for (const x of b) expect(x.h).toBeLessThanOrEqual(H * 0.5 + 0.01);
      const L = Math.min(...b.map((x) => x.x)), R = Math.max(...b.map((x) => x.x + x.w));
      const T = Math.min(...b.map((x) => x.y)), B = Math.max(...b.map((x) => x.y + x.h));
      expect(L).toBeCloseTo(W - R, 3); // centralizado na horizontal
      expect(T).toBeCloseTo(H - B, 3); // e na vertical
      expect(area(b) / (W * H)).toBeLessThan(0.5);
    }
  });
  it('proporção inválida vira 16:9', () => {
    const b = fillLayout([0, NaN, -1], W, H, G);
    expect(b).toHaveLength(3);
    expect(noOverlap(b)).toBe(true);
  });
  it('parede vazia ou sem tamanho', () => {
    expect(fillLayout([], W, H)).toEqual([]);
    expect(fillLayout([1], 0, H)).toEqual([]);
  });
});

describe('gridLayout', () => {
  it('células iguais e sem sobreposição', () => {
    const b = gridLayout([16 / 9, 16 / 9, 16 / 9, 16 / 9, 16 / 9], W, H, G);
    expect(noOverlap(b)).toBe(true);
    expect(new Set(b.map((x) => Math.round(x.w))).size).toBe(1);
  });
});

describe('freeSpot', () => {
  it('evita o espaço ocupado', () => {
    const r = freeSpot([{ x: 0, y: 0, w: 0.5, h: 1 }], 0.3, 0.3);
    expect(r.x).toBeGreaterThanOrEqual(0.5 - 1e-9);
  });
});

describe('livre: caixa no formato da mídia', () => {
  it('vídeo em pé não fica achatado; deitado não passa de metade da parede', async () => {
    const { fitRect } = await import('./layout');
    const W = 1366, H = 690;
    const tall = fitRect({ x: 0, y: 0, w: 0.3, h: 0.32 }, 0.75, W, H);
    expect((tall.w * W) / (tall.h * H)).toBeCloseTo(0.75, 2);
    expect(tall.h).toBeCloseTo(0.45, 2);
    const wide = fitRect({ x: 0.9, y: 0.9, w: 0.3, h: 0.32 }, 21 / 9, W, H);
    expect((wide.w * W) / (wide.h * H)).toBeCloseTo(21 / 9, 2);
    expect(wide.w).toBeLessThanOrEqual(0.5);
    expect(wide.x + wide.w).toBeLessThanOrEqual(1);
    expect(wide.y + wide.h).toBeLessThanOrEqual(1);
  });
  it('parede infinita: caixa longe do quadro base fica onde está', async () => {
    const { fitRect, toRect, freeSpot } = await import('./layout');
    const far = fitRect({ x: 2.5, y: -1, w: 0.3, h: 0.32 }, 16 / 9, 1366, 690);
    expect(far.x).toBe(2.5);
    expect(far.y).toBe(-1);
    expect(toRect({ x: -500, y: 2000, w: 300, h: 200 }, 1000, 500, true).x).toBe(-0.5);
    expect(toRect({ x: -500, y: 2000, w: 300, h: 200 }, 1000, 500).x).toBe(0);
    const s = freeSpot([], 0.3, 0.3, { x: 3, y: 2, w: 1, h: 1 });
    expect(s.x).toBeGreaterThanOrEqual(3);
    expect(s.y).toBeGreaterThanOrEqual(2);
  });
});
