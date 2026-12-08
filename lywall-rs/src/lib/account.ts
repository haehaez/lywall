// Ajudas do painel Perfil (conta online): bio sem marcas, cores do tema e data.

/** Tira as marcas de formatação da bio; o texto de spoiler some. Resultado é texto puro. */
export function plainBio(s: string | null | undefined): string {
  if (!s) return '';
  return s
    .replace(/\|\|[\s\S]*?\|\|/g, '')
    .split('\n')
    .map((l) => l.replace(/^\s*#{1,6}\s+/, '').replace(/^\s*[-*]\s+/, '• '))
    .join('\n')
    .replace(/\*\*([\s\S]+?)\*\*/g, '$1')
    .replace(/__([\s\S]+?)__/g, '$1')
    .replace(/~~([\s\S]+?)~~/g, '$1')
    .replace(/\*([^*\n]+?)\*/g, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** Cor de texto legível (clara ou escura) sobre as duas cores do tema. */
export function textOn(a: string, b: string): string {
  const lum = (h: string) => {
    const ch = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const L = Math.max(lum(a), lum(b));
  // contraste com branco = 1.05/(L+.05); com quase preto ≈ (L+.05)/.06
  return 1.05 / (L + 0.05) >= (L + 0.05) / 0.06 ? '#ffffff' : '#15131c';
}

/** Status do cartão: cor e texto. Sem internet = offline; sem status = online. */
export function statusInfo(s: string | null | undefined, offline: boolean): { cls: string; label: string } {
  // invisível aparece como Offline
  if (offline || s === 'offline') return { cls: 'offline', label: 'Offline' };
  if (s === 'idle') return { cls: 'idle', label: 'Ausente' };
  if (s === 'dnd') return { cls: 'dnd', label: 'Não perturbar' };
  return { cls: 'online', label: 'Online' };
}

/** "Na sala com Yuki e Ren" / "Sua sala · com Yuki, Ren e +2" / "Sua sala · esperando alguém" */
export function roomLine(names: string[], host: boolean): string {
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  const list = rest > 0 ? shown.join(', ') + ' e +' + rest
    : shown.length > 1 ? shown.slice(0, -1).join(', ') + ' e ' + shown[shown.length - 1] : shown[0] ?? '';
  if (host) return list ? 'Sua sala · com ' + list : 'Sua sala · esperando alguém';
  return list ? 'Na sala com ' + list : 'Na sala';
}

/** "agora", "há 5 min", "há 1 h 24 min" */
export function elapsed(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return 'há ' + m + ' min';
  const h = Math.floor(m / 60), r = m % 60;
  return 'há ' + h + ' h' + (r ? ' ' + r + ' min' : '');
}

export function memberSince(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}
