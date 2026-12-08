import { describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({ fileSrc: (p: string) => p, storeGet: vi.fn(async () => null), storeSet: vi.fn(async () => {}) }));

const { app, setMode, linkMedia, unlinkMedia, hasLinks, removeTile } = await import('./state.svelte');

const media = (id: string) => ({ id, type: 'media' as const, kind: 'video' as const, name: id, size: 1, path: id, src: id, asp: 1, px: 50, py: 50, z: 1, rate: 1, vol: 0, muted: true, quality: 0, rect: null, zi: 1 });

describe('linhas entre arquivos', () => {
  it('liga vários, não repete, não liga a si mesmo, desliga e limpa ao remover', () => {
    app.tiles = [media('a'), media('b'), media('c')];
    expect(linkMedia('a', 'b')).toBe('added');
    expect(linkMedia('b', 'a')).toBe('exists');
    expect(linkMedia('a', 'a')).toBe('invalid');
    expect(linkMedia('a', 'c')).toBe('added');
    expect(hasLinks('b')).toBe(true);
    removeTile('c');
    expect((app.tiles[0] as { links?: string[] }).links).toEqual(['b']);
    unlinkMedia('b');
    expect(hasLinks('a')).toBe(false);
  });
});

describe('memória do modo livre', () => {
  it('ao voltar para o livre, cada mídia volta para onde estava; só a nova pega a posição atual', () => {
    const mine = { x: 0.6, y: 0.5, w: 0.2, h: 0.3 };
    app.tiles = [
      { id: 'a', type: 'media', kind: 'video', name: 'a', size: 1, path: 'a', src: 'a', asp: 1, px: 50, py: 50, z: 1, rate: 1, vol: 0, muted: true, quality: 0, rect: mine, zi: 1 },
      { id: 'b', type: 'media', kind: 'video', name: 'b', size: 1, path: 'b', src: 'b', asp: 1, px: 50, py: 50, z: 1, rate: 1, vol: 0, muted: true, quality: 0, rect: null, zi: 2 },
    ];
    app.mode = 'free';
    setMode('fill');
    const layout = { a: { x: 0, y: 0, w: 0.5, h: 1 }, b: { x: 0.5, y: 0, w: 0.5, h: 1 } };
    setMode('free', layout);
    expect(app.tiles[0].rect).toEqual(mine);
    expect(app.tiles[1].rect).toEqual(layout.b);
  });
});
