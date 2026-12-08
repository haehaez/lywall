// Minimapa visível ou escondido (botão na barra de título; a escolha fica lembrada).
const KEY = 'ly-minimapa-oculto';

export const minimap = $state({
  hidden: typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1',
});

export function toggleMinimap() {
  minimap.hidden = !minimap.hidden;
  try { localStorage.setItem(KEY, minimap.hidden ? '1' : '0'); } catch {}
}
