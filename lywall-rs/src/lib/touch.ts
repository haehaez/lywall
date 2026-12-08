/**
 * Lê todos os campos (inclusive os de dentro) para o `$effect` do Svelte perceber qualquer mudança,
 * sem montar um texto da parede inteira a cada movimento.
 */
export function touch(v: unknown): void {
  if (!v || typeof v !== 'object') return;
  for (const k in v) touch((v as Record<string, unknown>)[k]);
}