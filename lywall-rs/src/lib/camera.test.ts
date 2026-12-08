import { describe, expect, it } from 'vitest';
import { CAM0, Z_MAX, Z_MIN, bounds, centerOn, fitAll, isHome, viewRect, zoomAt } from './camera';

describe('parede infinita: câmera', () => {
  it('câmera inicial mostra o quadro base inteiro', () => {
    expect(viewRect(CAM0, 1000, 500)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(isHome(CAM0)).toBe(true);
  });
  it('andar para a direita mostra a parte da direita', () => {
    const v = viewRect({ x: -500, y: 0, z: 1 }, 1000, 500);
    expect(v.x).toBeCloseTo(0.5);
  });
  it('zoom mantém parado o ponto debaixo do mouse', () => {
    const c = zoomAt(CAM0, 2, 300, 200);
    expect(300 * 1 - 0).toBeCloseTo((300 - c.x) / c.z * 1);
    expect((300 - c.x) / c.z).toBeCloseTo(300);
    expect((200 - c.y) / c.z).toBeCloseTo(200);
    expect(c.z).toBe(2);
  });
  it('zoom tem limites', () => {
    expect(zoomAt(CAM0, 100, 0, 0).z).toBe(Z_MAX);
    expect(zoomAt(CAM0, 0.0001, 0, 0).z).toBe(Z_MIN);
  });
  it('enquadrar tudo mostra mídias espalhadas longe do quadro base', () => {
    const rects = [{ x: -2, y: 0, w: 0.3, h: 0.3 }, { x: 3, y: 1.5, w: 0.3, h: 0.3 }];
    const c = fitAll(rects, 1000, 500);
    const v = viewRect(c, 1000, 500);
    const b = bounds(rects)!;
    expect(v.x).toBeLessThanOrEqual(b.x);
    expect(v.y).toBeLessThanOrEqual(b.y);
    expect(v.x + v.w).toBeGreaterThanOrEqual(b.x + b.w);
    expect(v.y + v.h).toBeGreaterThanOrEqual(b.y + b.h);
  });
  it('enquadrar poucas mídias não aproxima além de 100%', () => {
    expect(fitAll([{ x: 0.4, y: 0.4, w: 0.1, h: 0.1 }], 1000, 500).z).toBe(1);
  });
  it('centralizar num ponto', () => {
    const c = centerOn({ x: 0, y: 0, z: 2 }, 0.5, 0.5, 1000, 500);
    const v = viewRect(c, 1000, 500);
    expect(v.x + v.w / 2).toBeCloseTo(0.5);
    expect(v.y + v.h / 2).toBeCloseTo(0.5);
  });
});
