// Estilos prontos do texto: fonte + efeito + cores + movimento + fundo num clique.
import type { TextTile } from './types';

export type TextStyle = Pick<TextTile, 'font' | 'fx' | 'pal' | 'color' | 'color2' | 'move' | 'part' | 'bg' | 'bgColor'> & { id: string; label: string };

export const TEXT_STYLES: TextStyle[] = [
  { id: 'classico', label: 'Clássico', font: 'padrao', fx: 'solido', pal: 'custom', color: '#ffd1e8', color2: '#a8e4f0', move: 'beat', part: 'none', bg: 'none', bgColor: '#2a1f3d' },
  { id: 'holo', label: 'Holográfico', font: 'fredoka', fx: 'gradiente', pal: 'sorvete', color: '#e8a8d8', color2: '#a8e4f0', move: 'breathe', part: 'sparks', bg: 'none', bgColor: '#2a1f3d' },
  { id: 'neon', label: 'Neon', font: 'bebas', fx: 'neon', pal: 'custom', color: '#ff2a6d', color2: '#2eaaff', move: 'glow', part: 'none', bg: 'dark', bgColor: '#2a1f3d' },
  { id: 'fofo', label: 'Fofo', font: 'nunito', fx: 'gummy', pal: 'algodao', color: '#ff9ad5', color2: '#b5a3ff', move: 'sway', part: 'hearts', bg: 'none', bgColor: '#2a1f3d' },
  { id: 'legenda', label: 'Legenda', font: 'padrao', fx: 'solido', pal: 'custom', color: '#ffffff', color2: '#a8e4f0', move: 'none', part: 'none', bg: 'glass', bgColor: '#2a1f3d' },
  { id: 'retro', label: 'Retrô', font: 'pressstart', fx: 'pop', pal: 'custom', color: '#ffd23d', color2: '#ff2a6d', move: 'shake', part: 'none', bg: 'none', bgColor: '#2a1f3d' },
  { id: 'carta', label: 'Carta', font: 'caveat', fx: 'desenho', pal: 'custom', color: '#ffd6a5', color2: '#ffadc6', move: 'none', part: 'none', bg: 'color', bgColor: '#3a2430' },
  { id: 'prisma', label: 'Prisma', font: 'bungee', fx: 'prism', pal: 'lago', color: '#7fd8f6', color2: '#c3b8ff', move: 'beat', part: 'sparks', bg: 'none', bgColor: '#2a1f3d' },
];

/** Aplica um estilo pronto (não mexe no texto, posição nem na linha minhoca). */
export function applyStyle(t: TextTile, s: TextStyle) {
  const { id: _id, label: _l, ...rest } = s;
  Object.assign(t, rest);
}

/** Qual estilo pronto o texto está usando (ou null se foi mexido). */
export function styleOf(t: TextTile): string | null {
  return TEXT_STYLES.find((s) => s.font === t.font && s.fx === t.fx && s.pal === t.pal && s.color === t.color && s.move === t.move && s.part === t.part && s.bg === t.bg)?.id ?? null;
}
