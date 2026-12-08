// Preset salvo em conjunto: quem salva na sala convida os outros a salvar a mesma parede.
import type { Preset } from '../types';

export interface PresetOffer { id: string; name: string; from: string; at: number }

/** Convite vale 2 min (quem entra depois não recebe convite velho). */
export const OFFER_TTL = 120_000;

/** Confere um convite recebido pela sala; devolve null se inválido, meu, velho ou já visto. */
export function okOffer(v: unknown, me: string, now: number, seen: Set<string>): PresetOffer | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || typeof o.name !== 'string' || typeof o.from !== 'string' || typeof o.at !== 'number') return null;
  if (o.from === me || seen.has(o.id) || now - o.at > OFFER_TTL || o.at - now > OFFER_TTL) return null;
  const name = o.name.trim().slice(0, 40);
  if (!name) return null;
  return { id: o.id, name, from: o.from, at: o.at };
}

/** Acrescenta nomes ao "salvo em conjunto com" do preset (sem repetir). */
export function markTogether(p: Preset, names: string[]): Preset {
  const w = [...(p.with ?? [])];
  for (const n of names) if (n && !w.includes(n)) w.push(n.slice(0, 40));
  return { ...p, with: w.slice(0, 12) };
}

/** Lê o campo "with" gravado. */
export const cleanWith = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const w = v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.slice(0, 40)).slice(0, 12);
  return w.length ? w : undefined;
};
