/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { IMG_EXT, GIF_EXT, VIDEO_EXT, mimeOf } from './media';

describe('extensões aceitas', () => {
  it('jfif e variações do jpeg são imagem jpeg', () => {
    for (const e of ['jfif', 'jpe', 'pjpeg', 'pjp']) {
      expect(IMG_EXT).toContain(e);
      expect(mimeOf('foto.' + e.toUpperCase())).toBe('image/jpeg');
    }
  });
  it('as listas da interface são iguais às do Rust (proxy.rs)', () => {
    const rs = readFileSync(new URL('../../src-tauri/src/proxy.rs', import.meta.url), 'utf8');
    const list = (name: string) => {
      const m = new RegExp(`pub const ${name}: &\\[&str\\] =\\s*&\\[([^\\]]*)\\]`).exec(rs);
      return [...(m?.[1].matchAll(/"([a-z0-9]+)"/g) ?? [])].map((x) => x[1]).sort();
    };
    expect(list('VIDEO_EXT')).toEqual([...VIDEO_EXT].sort());
    expect(list('IMG_EXT')).toEqual([...IMG_EXT, ...GIF_EXT].sort());
  });
});
