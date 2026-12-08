import { afterEach, describe, expect, it, vi } from 'vitest';
import { throttle } from './throttle';

describe('envio da parede durante o arrasto', () => {
  afterEach(() => vi.useRealTimers());

  it('arrasto contínuo (mouse a cada 10 ms) envia ~30 vezes por segundo, não só no fim', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const go = throttle(fn, 33);
    for (let t = 0; t < 1000; t += 10) { go(); vi.advanceTimersByTime(10); }
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(24);
    expect(fn.mock.calls.length).toBeLessThanOrEqual(31);
  });

  it('cancelar não envia o que estava esperando', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const go = throttle(fn, 33);
    go(); go.cancel(); vi.advanceTimersByTime(100);
    expect(fn).not.toHaveBeenCalled();
  });
});
