import { describe, expect, it } from 'vitest';
import { parseNotes } from './notes';

describe('notas do balão de atualização', () => {
  it('separa novidades (+) e correções (-)', () => {
    expect(parseNotes('+ Texto novo; + Sala: preset; - Cor não encolhe;- Barra no lugar')).toEqual({
      news: ['Texto novo', 'Sala: preset'], fixes: ['Cor não encolhe', 'Barra no lugar'], other: '',
    });
  });
  it('aceita quebra de linha e texto solto', () => {
    expect(parseNotes('Versão de testes\n+ Algo')).toEqual({ news: ['Algo'], fixes: [], other: 'Versão de testes' });
  });
  it('vazio', () => {
    expect(parseNotes('')).toEqual({ news: [], fixes: [], other: '' });
  });
});
