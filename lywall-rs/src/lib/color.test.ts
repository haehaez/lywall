import { describe, expect, it } from 'vitest';
import { hexToHsv, hsvToHex, normHex, pushRecent } from './color';

describe('cores do seletor', () => {
  it('normaliza hex', () => {
    expect(normHex('ABC')).toBe('#aabbcc');
    expect(normHex(' #7A36CE ')).toBe('#7a36ce');
    expect(normHex('zz0000')).toBeNull();
  });
  it('ida e volta hex -> hsv -> hex', () => {
    for (const c of ['#000000', '#ffffff', '#ff0000', '#7336ce', '#ffd1e8', '#12ab34']) expect(hsvToHex(hexToHsv(c))).toBe(c);
  });
  it('hsv conhecido', () => {
    expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 });
    expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe('#00ff00');
  });
  it('recentes sem repetir e com limite', () => {
    expect(pushRecent(['#111111', '#222222'], '#222222')).toEqual(['#222222', '#111111']);
    expect(pushRecent([], 'xx')).toEqual([]);
    expect(pushRecent(['#1', '#2', '#3'].map((x) => x.padEnd(7, '0')), '#ffffff', 3)).toHaveLength(3);
  });
});
