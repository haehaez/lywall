import { describe, expect, it } from 'vitest';
import { touch } from './touch';

describe('touch', () => {
  it('lê os campos de dentro, inclusive em listas', () => {
    const lidos: string[] = [];
    const rect = { get x() { lidos.push('x'); return 1; } };
    touch([{ rect, nulo: null }]);
    expect(lidos).toEqual(['x']);
  });
});