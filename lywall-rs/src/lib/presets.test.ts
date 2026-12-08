import { describe, expect, it } from 'vitest';
import { fromLegacy, kindOf, parsePresets, pathsToCheck, restoreTile, snapshot, uniqueName, useCopies } from './presets';
import type { MediaTile, TextTile } from './types';

describe('cópias do preset em conjunto', () => {
  const saved = [
    { id: 'a', type: 'media', name: 'a.mp4', path: 'C:\\v\\a.mp4', copy: 'D:\\c\\a.mp4' },
    { id: 'b', type: 'ph', name: 'b.mp4', path: null, copy: 'D:\\c\\b.mp4', state: { px: 10, z: 2 } },
    { id: 'c', type: 'media', name: 'c.mp4', path: 'C:\\v\\c.mp4' },
    { id: 't', type: 'text', text: 'oi' },
  ];
  it('só confere quem tem cópia', () => {
    expect(pathsToCheck(saved)).toEqual(['C:\\v\\a.mp4', 'D:\\c\\a.mp4', 'D:\\c\\b.mp4']);
  });
  it('original sumiu: usa a cópia; original existe: mantém', () => {
    const gone = useCopies(saved, (p) => p.startsWith('D:'));
    expect(gone.used).toBe(2);
    expect(gone.tiles[0].path).toBe('D:\\c\\a.mp4');
    expect(gone.tiles[1]).toMatchObject({ type: 'media', path: 'D:\\c\\b.mp4', px: 10, z: 2 });
    const t = restoreTile(gone.tiles[1], (p) => 'asset://' + p) as MediaTile;
    expect(t.type).toBe('media');
    expect(t.copy).toBe('D:\\c\\b.mp4');
    const fine = useCopies(saved, () => true);
    expect(fine.used).toBe(1); // o b não tem original
    expect(fine.tiles[0].path).toBe('C:\\v\\a.mp4');
    expect(useCopies(saved, () => false).used).toBe(0); // cópia também sumiu
  });
  it('nome repetido na pasta da pessoa', () => {
    const u = new Set<string>();
    expect(uniqueName('a.mp4', u)).toBe('a.mp4');
    expect(uniqueName('A.mp4', u)).toBe('A (2).mp4');
  });
});

// preset como o app antigo gravava (snapshot() de app/index.html)
const OLD = [
  {
    name: 'Antigo', saved: 1700000000000,
    tiles: [
      { type: 'media', kind: 'video', name: 'a.mp4', size: 10, path: 'C:\\v\\a.mp4', state: { px: 30, py: 60, z: 2, asp: 1.77, rate: 1.5, vol: 0.4, muted: false }, x: 0, y: 0, w: 0.5, h: 400, zi: 1 },
      { type: 'media', kind: 'image', name: 'b.png', size: 5, path: null, state: { px: 50, py: 50, z: 1, asp: 1, rate: 1 }, x: 0.5, y: 0, w: 0.5, h: 400, zi: 2 },
      { type: 'text', text: 'oi', move: 'beat', part: 'hearts', color: '#ff0000', max: 80, font: 'nunito', fx: 'neon', pal: 'custom', color2: '#00ff00', link: 'fix', linkTo: 0, trail: 'on', x: 0.2, y: 500, w: 0.3, h: 300, zi: 3 },
    ],
  },
];

describe('conversão do formato antigo', () => {
  it('vira modo livre e mantém posições, enquadramento e textos', () => {
    const [p] = parsePresets(OLD);
    expect(p.name).toBe('Antigo');
    expect(p.mode).toBe('free');
    expect(p.tiles).toHaveLength(3);
    const [a, b, t] = p.tiles.map((e) => restoreTile(e as unknown as Record<string, unknown>, (x) => 'asset://' + x));
    expect(a!.type).toBe('media');
    const m = a as MediaTile;
    expect([m.px, m.py, m.z, m.rate, m.vol, m.muted]).toEqual([30, 60, 2, 1.5, 0.4, false]);
    expect(m.src).toBe('asset://C:\\v\\a.mp4');
    expect(m.rect!.w).toBeCloseTo(0.5);
    expect(m.rect!.h).toBeCloseTo(400 / 800);
    // sem caminho: arquivo aguardando
    expect(b!.type).toBe('ph');
    // texto: linha fixa aponta para o id novo do primeiro tile
    const tx = t as TextTile;
    expect(tx.type).toBe('text');
    expect(tx.link).toBe('fix');
    expect(tx.linkTo).toBe(a!.id);
    expect([tx.text, tx.fx, tx.font, tx.part]).toEqual(['oi', 'neon', 'nunito', 'hearts']);
  });

  it('linha fixa com alvo inválido cai para "mais próximo"', () => {
    const r = fromLegacy([{ type: 'text', text: 'x', link: 'fix', linkTo: 9, x: 0, y: 0, w: 0.2, h: 100 }]);
    expect(r.tiles[0].link).toBe('auto');
    expect(r.tiles[0].linkTo).toBeNull();
  });

  it('ignora lixo', () => {
    expect(parsePresets(null)).toEqual([]);
    expect(parsePresets([{ name: 1 }, 'x', { name: 'ok', tiles: [] }])).toHaveLength(1);
    expect(parsePresets({ presets: [{ name: 'a', tiles: [] }] })).toHaveLength(1);
  });
});

describe('formato novo', () => {
  it('ida e volta preserva tudo, sem o endereço', () => {
    const tile = restoreTile({ type: 'media', id: 'm1', name: 'c.webm', path: 'D:\\c.webm', px: 10, py: 20, z: 3, asp: 2, rate: 1, vol: 0.5, muted: true, zi: 4 }, (x) => 'u:' + x)!;
    const s = snapshot('grid', [tile]);
    expect(s.mode).toBe('grid');
    expect('src' in s.tiles[0]).toBe(false);
    const back = restoreTile(s.tiles[0] as unknown as Record<string, unknown>, (x) => 'u:' + x) as MediaTile;
    expect(back.id).toBe('m1');
    expect(back.src).toBe('u:D:\\c.webm');
    expect([back.px, back.py, back.z]).toEqual([10, 20, 3]);
  });
  it('valores fora da faixa são corrigidos', () => {
    const t = restoreTile({ type: 'media', name: 'x.mp4', path: 'C:\\x.mp4', z: 99, px: -5, rate: 0 }, (x) => x) as MediaTile;
    expect(t.z).toBe(8);
    expect(t.px).toBe(0);
    expect(t.rate).toBe(0.25);
  });
  it('tipo pelo nome', () => {
    expect(kindOf('a.GIF')).toBe('gif');
    expect(kindOf('a.jpeg')).toBe('image');
    expect(kindOf('foto.JFIF')).toBe('image');
    expect(kindOf('a.jpe')).toBe('image');
    expect(kindOf('a.ico')).toBe('image');
    expect(kindOf('cam.m2ts')).toBe('video');
    expect(kindOf('a.mkv')).toBe('video');
    expect(kindOf('colado', 'image/png')).toBe('image');
  });
});
