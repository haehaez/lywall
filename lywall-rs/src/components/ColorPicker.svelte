<script lang="ts">
  // Seletor de cor próprio (no lugar do seletor nativo do Windows): quadro de saturação/brilho,
  // faixa de matiz, campo hex, conta-gotas e cores recentes.
  import { hexToHsv, hsvToHex, normHex, pushRecent, type HSV } from '../lib/color';
  import Icon from './Icon.svelte';

  let { value, onstart, onpick }: {
    value: string;
    /** antes da primeira mudança de um gesto (para o desfazer) */
    onstart?: () => void;
    onpick: (hex: string) => void;
  } = $props();

  const KEY = 'ly-cores-recentes';
  let recent = $state<string[]>((() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((x: unknown) => typeof x === 'string'); } catch { return []; } })());

  let hsv = $state<HSV>(hexToHsv(value));
  let hexTxt = $state(value);
  // o valor mudou por fora (estilo pronto, bolinha, desfazer): acompanha
  $effect(() => { if (normHex(value) !== hsvToHex(hsv)) { hsv = hexToHsv(value); } hexTxt = value; });

  const cur = $derived(hsvToHex(hsv));
  const pure = $derived(hsvToHex({ h: hsv.h, s: 1, v: 1 }));

  let started = false;
  function begin() { if (!started) { started = true; onstart?.(); } }
  function done() {
    if (!started) return;
    started = false;
    recent = pushRecent(recent, cur);
    try { localStorage.setItem(KEY, JSON.stringify(recent)); } catch { /* sem espaço */ }
  }
  function set(n: HSV) { hsv = n; onpick(hsvToHex(n)); }
  function apply(hex: string) { begin(); hsv = hexToHsv(hex); onpick(hex); done(); }

  /* arrastar no quadro e na faixa */
  function drag(e: PointerEvent, kind: 'sv' | 'hue') {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    begin();
    const at = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
      if (kind === 'sv') set({ h: hsv.h, s: x, v: 1 - y });
      else set({ ...hsv, h: Math.min(359.9, x * 360) });
    };
    at(e);
    const mv = (ev: PointerEvent) => at(ev);
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); done(); };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  function key(e: KeyboardEvent, kind: 'sv' | 'hue') {
    const d = e.shiftKey ? 0.1 : 0.02;
    const k: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const m = k[e.key];
    if (!m) return;
    e.preventDefault();
    begin();
    if (kind === 'sv') set({ h: hsv.h, s: Math.min(1, Math.max(0, hsv.s + m[0] * d)), v: Math.min(1, Math.max(0, hsv.v + m[1] * d)) });
    else set({ ...hsv, h: (hsv.h + (m[0] || m[1]) * d * 360 + 360) % 360 });
    done();
  }
  function typed() {
    const h = normHex(hexTxt);
    if (h) apply(h); else hexTxt = cur;
  }
  const canDrop = typeof window !== 'undefined' && 'EyeDropper' in window;
  async function eyedrop() {
    try {
      const r = await new (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper().open();
      const h = normHex(r.sRGBHex);
      if (h) apply(h);
    } catch { /* cancelado */ }
  }
</script>

<div class="cp">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="sv" style="--hue:{pure}" role="slider" tabindex="0" aria-label="Saturação e brilho" aria-valuenow={Math.round(hsv.s * 100)}
    onpointerdown={(e) => drag(e, 'sv')} onkeydown={(e) => key(e, 'sv')}>
    <span class="knob" style="left:{hsv.s * 100}%;top:{(1 - hsv.v) * 100}%;background:{cur}"></span>
  </div>
  <div class="row">
    <span class="now" style="background:{cur}"></span>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="hue" role="slider" tabindex="0" aria-label="Matiz" aria-valuenow={Math.round(hsv.h)}
      onpointerdown={(e) => drag(e, 'hue')} onkeydown={(e) => key(e, 'hue')}>
      <span class="knob" style="left:{(hsv.h / 360) * 100}%;background:{pure}"></span>
    </div>
  </div>
  <div class="row">
    <label class="hex"><span>#</span><input type="text" maxlength="7" spellcheck="false" aria-label="Cor em hexadecimal"
      value={hexTxt.replace('#', '')} oninput={(e) => (hexTxt = e.currentTarget.value)} onblur={typed}
      onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); typed(); } }} /></label>
    {#if canDrop}<button class="drop" onclick={eyedrop} title="Pegar uma cor da tela" aria-label="Conta-gotas"><Icon name="pipette" size={15} /></button>{/if}
  </div>
  {#if recent.length}
    <div class="rec">
      <small>Recentes</small>
      <div>{#each recent as c (c)}<button class="sw" class:cur={c === cur} style="background:{c}" aria-label={c} title={c} onclick={() => apply(c)}></button>{/each}</div>
    </div>
  {/if}
</div>

<style>
  .cp { display: flex; flex-direction: column; gap: 10px; }
  .sv {
    position: relative; height: 150px; border-radius: 10px; cursor: crosshair; touch-action: none; outline: none;
    background: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, var(--hue));
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
  }
  .sv:focus-visible, .hue:focus-visible { box-shadow: 0 0 0 2px var(--accent); }
  .knob {
    position: absolute; width: 16px; height: 16px; border-radius: 50%; transform: translate(-50%, -50%); pointer-events: none;
    border: 2.5px solid #fff; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35), 0 2px 6px rgba(0, 0, 0, 0.45);
  }
  .row { display: flex; align-items: center; gap: 10px; }
  .now { width: 26px; height: 26px; border-radius: 50%; flex: none; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2); }
  .hue {
    position: relative; flex: 1; height: 12px; border-radius: 99px; cursor: pointer; touch-action: none; outline: none;
    background: linear-gradient(90deg, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00);
  }
  .hue .knob { top: 50%; }
  .hex { flex: 1; display: flex; align-items: center; gap: 4px; height: 30px; padding: 0 10px; border: 1px solid var(--line-2); border-radius: 8px; background: rgba(255, 255, 255, 0.03); }
  .hex:focus-within { border-color: var(--accent); }
  .hex span { color: var(--text-3); font-size: 12.5px; }
  .hex input { flex: 1; min-width: 0; border: 0; background: none; padding: 0; color: var(--text); font: 500 12.5px/1 ui-monospace, monospace; text-transform: uppercase; outline: none; box-shadow: none; }
  .drop { width: 30px; height: 30px; border: 1px solid var(--line-2); border-radius: 8px; background: none; color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; }
  .drop:hover { color: var(--text); border-color: var(--accent); }
  .rec { display: flex; flex-direction: column; gap: 5px; }
  .rec small { font-size: 11px; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; }
  .rec div { display: flex; flex-wrap: wrap; gap: 5px; }
  .sw { width: 20px; height: 20px; border-radius: 6px; border: 2px solid transparent; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18); }
  .sw.cur { border-color: #fff; }
</style>
