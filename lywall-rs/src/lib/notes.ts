// Notas da atualização: "+ novidade; - correção" vira duas listas para o balão.
export interface Notes { news: string[]; fixes: string[]; other: string }

export function parseNotes(raw: string): Notes {
  const out: Notes = { news: [], fixes: [], other: '' };
  const parts = String(raw || '').split(/[;\n]/).map((s) => s.trim()).filter(Boolean);
  const rest: string[] = [];
  for (const p of parts) {
    const m = /^([+\-–•])\s*(.+)$/.exec(p);
    if (m && m[1] === '+') out.news.push(m[2].trim());
    else if (m && (m[1] === '-' || m[1] === '–')) out.fixes.push(m[2].trim());
    else rest.push(m ? m[2].trim() : p);
  }
  out.other = rest.join('; ');
  return out;
}
