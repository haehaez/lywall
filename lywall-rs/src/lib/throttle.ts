/**
 * Chama `fn` no máximo uma vez a cada `ms`, sem reiniciar o relógio a cada chamada
 * (diferente de "debounce": durante um arrasto contínuo continua enviando).
 */
export function throttle(fn: () => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const call = () => {
    if (t) return;
    t = setTimeout(() => { t = undefined; fn(); }, ms);
  };
  call.cancel = () => { clearTimeout(t); t = undefined; };
  return call;
}
