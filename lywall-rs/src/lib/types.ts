// Tipos compartilhados da interface.

export type Kind = 'video' | 'image' | 'gif';
export type LayoutMode = 'fill' | 'grid' | 'free';

/** Retângulo em frações da área da parede (0–1). */
export interface Rect { x: number; y: number; w: number; h: number }

export interface MediaTile {
  id: string;
  type: 'media';
  kind: Kind;
  name: string;
  size: number;
  /** caminho no disco (null para mídia colada/sem arquivo) */
  path: string | null;
  /** cópia guardada pelo preset em conjunto (usada se o original sumir) */
  copy?: string | null;
  /** endereço que o <video>/<img> usa */
  src: string;
  /** largura/altura natural (0 até carregar) */
  asp: number;
  /** enquadramento (0–100) e zoom (1–8) */
  px: number; py: number; z: number;
  rate: number; vol: number; muted: boolean;
  /** cópia leve escolhida (altura) ou 0 = original */
  quality: number;
  /** linhas ligando este arquivo a outros (ids); cada par fica guardado só num dos lados */
  links?: string[];
  /** posição no modo livre */
  rect: Rect | null;
  zi: number;
}

export interface TextTile {
  id: string;
  type: 'text';
  text: string;
  move: 'beat' | 'shake' | 'breathe' | 'sway' | 'glow' | 'none';
  part: 'none' | 'hearts' | 'sparks';
  color: string; color2: string;
  max: number;
  font: string;
  fx: string;
  pal: string;
  link: 'off' | 'auto' | 'fix';
  /** id do tile alvo quando link = 'fix' */
  linkTo: string | null;
  trail: 'on' | 'off';
  /** fundo da caixa */
  bg: 'none' | 'dark' | 'glass' | 'color';
  bgColor: string;
  rect: Rect;
  zi: number;
}

/** Arquivo de um preset que ainda não foi encontrado no disco. */
export interface PlaceholderTile {
  id: string;
  type: 'ph';
  kind: Kind;
  name: string;
  size: number;
  path: string | null;
  /** cópia guardada pelo preset em conjunto (usada se o original sumir) */
  copy?: string | null;
  state: { px: number; py: number; z: number; asp: number; rate: number; vol: number; muted: boolean };
  rect: Rect | null;
  zi: number;
}

export type Tile = MediaTile | TextTile | PlaceholderTile;

export interface Wall { mode: LayoutMode; tiles: Tile[] }

export interface Preset {
  /** nome do preset principal, quando este é uma variante dele */
  variantOf?: string;
  name: string; saved: number; mode: LayoutMode; tiles: SavedTile[];
  /** salvo em conjunto na sala com estas pessoas */
  with?: string[];
}

/** Tile gravado (sem src, que é refeito ao carregar). */
export type SavedTile =
  | (Omit<MediaTile, 'src'>)
  | TextTile
  | PlaceholderTile;

export interface RemoteConfig {
  schema?: number;
  features?: Record<string, { on: boolean; msg?: string }>;
  texts?: Record<string, string>;
  numbers?: Record<string, number>;
  notices?: Notice[];
  maintenance?: { start: string; end: string; text?: string } | null;
  banner?: Banner | null;
  badges?: Record<string, { type: 'novo' | 'atualizado'; until?: string }>;
  updates?: { enabled: boolean; msg?: string };
  updatedAt?: string;
}

export interface Notice {
  id: string;
  kind: 'temp' | 'expira' | 'tempo';
  title?: string;
  text?: string;
  once?: boolean;
  expires?: string;
  seconds?: number;
}

export interface Banner {
  kind: 'atualizacao' | 'manutencao' | 'evento';
  text: string;
  style?: { font?: string; effect?: string; colors?: string[]; speed?: number };
  window?: { start: string; end: string };
}
