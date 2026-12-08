import { describe, expect, it } from 'vitest';
import { markTogether, okOffer, OFFER_TTL } from './presetOffer';
import { parsePresets } from '../presets';

describe('preset salvo em conjunto', () => {
  const now = 1_000_000;
  const ok = { id: 'a1', name: ' Noite ', from: 'u2', at: now };

  it('aceita convite válido de outra pessoa', () => {
    expect(okOffer(ok, 'u1', now, new Set())).toEqual({ id: 'a1', name: 'Noite', from: 'u2', at: now });
  });
  it('ignora convite meu, repetido, velho ou malformado', () => {
    expect(okOffer(ok, 'u2', now, new Set())).toBeNull();
    expect(okOffer(ok, 'u1', now, new Set(['a1']))).toBeNull();
    expect(okOffer(ok, 'u1', now + OFFER_TTL + 1, new Set())).toBeNull();
    expect(okOffer({ ...ok, name: '  ' }, 'u1', now, new Set())).toBeNull();
    expect(okOffer({ id: 1 }, 'u1', now, new Set())).toBeNull();
    expect(okOffer(null, 'u1', now, new Set())).toBeNull();
  });
  it('marca com quem foi salvo, sem repetir', () => {
    const p = { name: 'x', saved: 1, mode: 'free' as const, tiles: [] };
    const a = markTogether(markTogether(p, ['Ana']), ['Ana', 'Bia']);
    expect(a.with).toEqual(['Ana', 'Bia']);
    expect(p).not.toHaveProperty('with');
  });
  it('o "em conjunto" sobrevive ao gravar e ler', () => {
    const [p] = parsePresets([{ name: 'x', mode: 'free', tiles: [], with: ['Ana', 3, ''] }]);
    expect(p.with).toEqual(['Ana']);
    expect(parsePresets([{ name: 'y', mode: 'free', tiles: [] }])[0]).not.toHaveProperty('with');
  });
});
