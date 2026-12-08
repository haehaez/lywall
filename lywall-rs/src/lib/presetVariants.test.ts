import { describe, expect, it } from 'vitest';
import { groupPresets, miniRects, parsePresets, putPreset, removePreset, renameInList, rootName, signature, variantName } from './presets';
import type { Preset } from './types';

const mk = (name: string, extra: Partial<Preset> = {}): Preset => ({ name, saved: 1, mode: 'free', tiles: [], ...extra });
const withCopy = (name: string, copy: string, extra: Partial<Preset> = {}) =>
  mk(name, { tiles: [{ id: 'a', type: 'media', copy }] as unknown as Preset['tiles'], ...extra });

describe('variantes de preset', () => {
  it('atualizar substitui sem duplicar e continua variante', () => {
    const l = [mk('A'), mk('A v2', { variantOf: 'A' })];
    expect(putPreset(l, mk('A v2', { saved: 9 }))).toBe(true);
    expect(l).toHaveLength(2);
    expect(l[1]).toMatchObject({ saved: 9, variantOf: 'A' });
  });
  it('variante de variante fica no principal e ganha nome livre', () => {
    const l = [mk('A'), mk('A v2', { variantOf: 'A' })];
    expect(rootName(l, 'A v2')).toBe('A');
    expect(variantName(l, 'A')).toBe('A v3');
    expect(variantName(l, 'A', 'Noite')).toBe('Noite');
    expect(variantName(l, 'A', 'A')).toBe('A v3');
    expect(variantName(l, 'x'.repeat(40)).length).toBeLessThanOrEqual(40);
  });
  it('agrupa, renomeia e exclui sem perder variantes', () => {
    const l = [mk('A'), mk('B'), mk('A v2', { variantOf: 'A' })];
    expect(groupPresets(l).map((g) => [g.p.name, g.variants.length])).toEqual([['A', 1], ['B', 0]]);
    expect(renameInList(l, 'A', 'B')).toBe(false);
    expect(renameInList(l, 'A', 'C')).toBe(true);
    expect(l[2].variantOf).toBe('C');
    removePreset(l, 'C');
    expect(groupPresets(l).map((g) => g.p.name)).toEqual(['B', 'A v2']);
  });
  it('excluir não apaga cópia que outra variante usa', () => {
    const l = [withCopy('A', 'c1'), withCopy('A v2', 'c1', { variantOf: 'A' })];
    expect(removePreset(l, 'A')).toEqual([]);
    expect(removePreset(l, 'A v2')).toEqual(['c1']);
  });
  it('variantOf sobrevive a gravar e ler', () => {
    expect(parsePresets([mk('A v2', { variantOf: 'A' })])[0].variantOf).toBe('A');
  });
});
describe('painel de presets', () => {
  const t = (name: string, x: number) => ({ id: name, type: 'media', name, rect: { x, y: 0, w: 0.2, h: 0.2 } }) as unknown as Preset['tiles'][number];
  it('percebe troca de arquivo e movimento, não a ordem', () => {
    const a = signature('free', [t('a', 0), t('b', 0.5)]);
    expect(signature('free', [t('b', 0.5), t('a', 0.001)])).toBe(a);
    expect(signature('free', [t('c', 0), t('b', 0.5)])).not.toBe(a);
    expect(signature('free', [t('a', 0.3), t('b', 0.5)])).not.toBe(a);
  });
  it('miniatura cabe no quadro mesmo fora dele', () => {
    for (const r of miniRects(mk('A', { tiles: [t('a', -3), t('b', 8)] }))) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(1.0001);
    }
  });
});