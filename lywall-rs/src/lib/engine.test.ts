import { describe, expect, it } from 'vitest';
import { analyzePCM, MET_DEF, program, sanitize } from './metronome';
import { anchors, homes, nearest, pathD, spawnAt, step, N } from './worm';
import { colorsOf, fxVars, textColors, PALETTES } from './fx';

describe('metrônomo: programa de andamento', () => {
  it('constante', () => {
    const p = program({ ...MET_DEF, mode: 'const', bpm: 100 });
    expect(p.bpmAt(0)).toBe(100);
    expect(p.bpmAt(999)).toBe(100);
  });
  it('crescente sobe e depois se mantém', () => {
    const p = program({ ...MET_DEF, mode: 'up', lo: 60, hi: 180, ramp: 1 });
    expect(p.bpmAt(0)).toBe(60);
    expect(p.bpmAt(30)).toBeCloseTo(120);
    expect(p.bpmAt(60)).toBeCloseTo(180);
    expect(p.bpmAt(500)).toBe(180);
  });
  it('ondas ficam entre o mínimo e o máximo', () => {
    const p = program({ ...MET_DEF, mode: 'waves', lo: 80, hi: 140, per: 20 });
    for (let t = 0; t < 60; t += 0.7) { const b = p.bpmAt(t); expect(b).toBeGreaterThanOrEqual(80 - 1e-9); expect(b).toBeLessThanOrEqual(140 + 1e-9); }
    expect(p.bpmAt(10)).toBeCloseTo(140);
  });
  it('edge alterna base e pico', () => {
    let s = 0; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    const p = program({ ...MET_DEF, mode: 'edge', base: 90, peak: 220 }, rnd);
    const seen = new Set<number>();
    for (let t = 0; t < 600; t += 1) seen.add(Math.round(p.bpmAt(t)));
    expect([...seen].sort()).toEqual([220, 90]);
  });
  it('níveis usam só os valores da lista', () => {
    const p = program({ ...MET_DEF, mode: 'levels', lv: '70, 150, abc, 999' });
    for (let t = 0; t < 400; t += 3) expect([70, 150]).toContain(p.bpmAt(t));
  });
  it('sanitize descarta chave errada e tipo errado', () => {
    const p = sanitize({ bpm: '200', vol: 0.3, mode: 'xx', lixo: 1 });
    expect(p.bpm).toBe(120);
    expect(p.vol).toBe(0.3);
    expect(p.mode).toBe('const');
    expect('lixo' in p).toBe(false);
  });
  it('acha as batidas de um sinal a 120 BPM', async () => {
    const sr = 22050, secs = 20, x = new Float32Array(sr * secs);
    for (let b = 0; b < secs * 2; b++) {
      const i0 = Math.round(b * 0.5 * sr);
      for (let k = 0; k < 600 && i0 + k < x.length; k++) x[i0 + k] = Math.sin(k * 0.6) * Math.exp(-k / 120);
    }
    const r = await analyzePCM(x, null, sr);
    expect(r.beats.length).toBeGreaterThan(30);
    expect(r.bpm).toBeGreaterThan(115);
    expect(r.bpm).toBeLessThan(125);
  });
});

describe('minhoca', () => {
  const box = { l: 0, t: 0, w: 100, h: 60 };
  it('escolhe o tile mais perto', () => {
    const c = [{ id: 'longe', r: { l: 800, t: 0, w: 100, h: 100 } }, { id: 'perto', r: { l: 200, t: 0, w: 100, h: 100 } }];
    expect(nearest(box, c)!.id).toBe('perto');
    expect(nearest(box, [])).toBeNull();
  });
  it('sem linha quando a caixa está em cima do alvo', () => {
    expect(anchors(box, { l: 0, t: 0, w: 100, h: 60 })).toBeNull();
    const a = anchors(box, { l: 300, t: 0, w: 100, h: 60 })!;
    expect(a.s.x).toBeGreaterThanOrEqual(100);
    expect(a.e.x).toBeGreaterThan(300);
  });
  it('mola: pontas grudadas, meio se aproxima', () => {
    const a = anchors(box, { l: 300, t: 0, w: 100, h: 60 })!;
    const hs = homes(a, 1, 0, 0);
    expect(hs).toHaveLength(N);
    const pts = hs.map((p) => ({ x: p.x, y: p.y + 50 }));
    const d0 = Math.abs(pts[3].y - hs[3].y);
    for (let i = 0; i < 30; i++) step(pts, hs, 1);
    expect(pts[0]).toMatchObject({ x: hs[0].x, y: hs[0].y });
    expect(Math.abs(pts[3].y - hs[3].y)).toBeLessThan(d0);
    expect(pathD(pts).startsWith('M')).toBe(true);
  });
  it('partícula nasce dentro da borda e sai para fora', () => {
    for (let i = 0; i < 50; i++) {
      const p = spawnAt(100, 60, Math.random);
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(100);
      expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(60);
    }
  });
});

describe('efeitos de texto', () => {
  it('cores mínimas por efeito', () => {
    expect(colorsOf({ effect: 'gradiente', colors: ['#ff0000'] })).toEqual(['#ff0000', '#ffffff']);
    expect(colorsOf({ effect: 'prism' }).length).toBe(6);
    expect(colorsOf({ effect: 'xx', colors: ['nada'] })).toEqual(['#ffd1e8']);
  });
  it('paleta vale só para efeitos de várias cores', () => {
    expect(textColors('solido', 'uva', '#111111', '#222222')).toEqual(['#111111']);
    expect(textColors('gummy', 'uva', '#111111', '#222222')).toEqual(PALETTES.find((p) => p.id === 'uva')!.colors);
    expect(textColors('gummy', 'custom', '#111111', '#222222')).toEqual(['#111111', '#222222']);
  });
  it('gummy desenha letra por letra; fonte entra no estilo', () => {
    const v = fxVars({ effect: 'gummy', font: 'bebas' });
    expect(v.letters).toBe(true);
    expect(v.cls).toBe('lyfx lyfx-gummy');
    expect(v.style).toContain('Bebas Neue');
  });
});
