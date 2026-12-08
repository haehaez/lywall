import { mount } from 'svelte'
// fonte da interface: Outfit (licença OFL)
import '@fontsource-variable/outfit'
import './app.css'
import App from './App.svelte'
import { log } from './lib/api'

// controles deslizantes: --p = quanto está preenchido (o degradê ocupa essa parte do trilho)
const fillRange = (r: HTMLInputElement) => {
  const min = +r.min || 0, max = r.max === '' ? 100 : +r.max
  r.style.setProperty('--p', (max > min ? ((+r.value - min) / (max - min)) * 100 : 0) + '%')
}
const isRange = (n: unknown): n is HTMLInputElement => n instanceof HTMLInputElement && n.type === 'range'
document.addEventListener('input', (e) => { if (isRange(e.target)) fillRange(e.target) }, true)
new MutationObserver((ms) => {
  for (const m of ms) {
    if (m.type === 'attributes' && isRange(m.target)) fillRange(m.target)
    for (const n of m.addedNodes) if (n instanceof Element) {
      if (isRange(n)) fillRange(n)
      n.querySelectorAll?.('input[type=range]').forEach((r) => fillRange(r as HTMLInputElement))
    }
  }
}).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['value', 'min', 'max'] })
// valores trocados pelo próprio app (sem evento): pega na hora da escrita, sem ficar conferindo
const valor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
Object.defineProperty(HTMLInputElement.prototype, 'value', {
  ...valor,
  set(this: HTMLInputElement, v: string) {
    valor.set!.call(this, v)
    // depois: min/max podem ser escritos logo em seguida
    if (this.type === 'range') queueMicrotask(() => fillRange(this))
  },
})

// erros que ninguém tratou vão para o ly.log (sem repetir o mesmo em 30 s, no máximo 40 por abertura)
const seen = new Map<string, number>()
let logged = 0
function logErr(kind: string, e: unknown, where = '') {
  const msg = (e instanceof Error ? (e.stack || e.message).split('\n').slice(0, 3).join(' | ') : String(e)).slice(0, 300)
  const key = kind + msg, now = Date.now()
  if (logged >= 40 || now - (seen.get(key) || 0) < 30000) return
  seen.set(key, now); logged++
  log(`erro na tela (${kind}): ${msg}${where}`)
}
window.addEventListener('error', (ev) => logErr('script', ev.error ?? ev.message, ev.filename ? ` @ ${ev.filename.split('/').pop()}:${ev.lineno}` : ''))
window.addEventListener('unhandledrejection', (ev) => logErr('promessa', ev.reason))

const app = mount(App, {
  target: document.getElementById('app')!,
})

// tira a tela de carregando depois que o app desenhou a primeira vez
requestAnimationFrame(() => requestAnimationFrame(() => {
  const b = document.getElementById('boot')
  if (!b) return
  b.classList.add('out')
  setTimeout(() => b.remove(), 400)
}))

export default app
