<script lang="ts">
  // Minimapa da parede infinita: mídias/textos + o pedaço na tela; clicar/arrastar leva a câmera até lá.
  import { bounds, centerOn, isHome, viewRect, zoomAt, type Cam } from '../lib/camera';
  import { minimap } from '../lib/minimap.svelte';
  import type { Rect } from '../lib/types';
  import Icon from './Icon.svelte';

  let { rects, cam, W, H, onfit, onreset, onjump }: {
    rects: Rect[]; cam: Cam; W: number; H: number;
    onfit: () => void; onreset: () => void; onjump: (c: Cam) => void;
  } = $props();

  const MW = 140, MH = 86;
  const view = $derived(viewRect(cam, W, H));
  // área do mapa: tudo que existe + o que está na tela, com folga
  const area = $derived.by(() => {
    const b = bounds([...rects, view, { x: 0, y: 0, w: 1, h: 1 }])!;
    const pad = Math.max(b.w, b.h) * 0.08;
    const a = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
    // mesma proporção do mapa (em px da parede)
    const ar = (a.w * W) / Math.max(1, a.h * H), mr = MW / MH;
    if (ar > mr) { const nh = (a.w * W) / mr / H; a.y -= (nh - a.h) / 2; a.h = nh; }
    else { const nw = (a.h * H * mr) / W; a.x -= (nw - a.w) / 2; a.w = nw; }
    return a;
  });
  const sx = (x: number) => ((x - area.x) / area.w) * MW;
  const sy = (y: number) => ((y - area.y) / area.h) * MH;
  const pct = $derived(Math.round(cam.z * 100));

  let svg: SVGSVGElement;
  let dragging = false;
  function jump(e: PointerEvent) {
    const r = svg.getBoundingClientRect();
    const fx = area.x + ((e.clientX - r.left) / r.width) * area.w;
    const fy = area.y + ((e.clientY - r.top) / r.height) * area.h;
    onjump(centerOn(cam, fx, fy, W, H));
  }
  function down(e: PointerEvent) {
    e.stopPropagation();
    dragging = true;
    svg.setPointerCapture(e.pointerId);
    jump(e);
  }
  const move = (e: PointerEvent) => { if (dragging) jump(e); };
  const up = () => (dragging = false);

  // 100%: volta o zoom a 100% sem sair do lugar (em volta do meio da tela)
  const zoom100 = () => onjump(zoomAt(cam, 1 / cam.z, W / 2, H / 2));
</script>

{#if !minimap.hidden}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="mm"onpointerdown={(e) => e.stopPropagation()} onwheel={(e) => e.stopPropagation()}>
  <svg bind:this={svg} width={MW} height={MH} viewBox="0 0 {MW} {MH}" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    <rect class="base" x={sx(0)} y={sy(0)} width={(1 / area.w) * MW} height={(1 / area.h) * MH} />
    {#each rects as r, i (i)}
      <rect class="it" x={sx(r.x)} y={sy(r.y)} width={Math.max(1.5, (r.w / area.w) * MW)} height={Math.max(1.5, (r.h / area.h) * MH)} rx="1" />
    {/each}
    <rect class="view" x={sx(view.x)} y={sy(view.y)} width={(view.w / area.w) * MW} height={(view.h / area.h) * MH} rx="2" />
  </svg>
  <div class="bar">
    <button class="z" onclick={zoom100} title="Zoom em 100%" disabled={Math.abs(cam.z - 1) < 0.005}>{pct}%</button>
    <button class="ic" onclick={onreset} title="Voltar ao início da parede" aria-label="Voltar ao início" disabled={isHome(cam)}><Icon name="home" size={13} /></button>
    <button class="ic" onclick={onfit} title="Ver tudo" aria-label="Ver tudo"><Icon name="expand" size={13} /></button>
  </div>
</div>
{/if}

<style>
  .mm {
    position: absolute; right: 12px; bottom: 12px; z-index: 300; padding: 6px; border-radius: 10px;
    background: rgba(12, 13, 18, 0.82); border: 1px solid var(--line); backdrop-filter: blur(8px);
    display: flex; flex-direction: column; gap: 6px; opacity: 0.55; transition: opacity 0.2s;
  }
  .mm:hover { opacity: 1; }
  svg { display: block; cursor: pointer; border-radius: 6px; background: #07080a; }
  .base { fill: none; stroke: rgba(255, 255, 255, 0.12); stroke-dasharray: 3 3; }
  .it { fill: rgba(199, 182, 245, 0.45); stroke: rgba(236, 230, 252, 0.95); stroke-width: 1; paint-order: stroke; }
  .view { fill: rgba(169, 214, 245, 0.08); stroke: #c7b6f5; stroke-width: 1.2; }
  .bar { display: flex; gap: 4px; }
  .bar button {
    flex: 1; height: 22px; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    font: inherit; font-size: 11.5px; color: var(--text-2); background: #16171d; border: 1px solid var(--line); border-radius: 6px; cursor: pointer;
  }
  .bar button:hover:not(:disabled) { border-color: #c7b6f5; color: var(--text); }
  .bar button:disabled { opacity: 0.5; cursor: default; }
  .bar .z { font-variant-numeric: tabular-nums; }
  .bar .ic { flex: 0 0 26px; padding: 0; }
</style>
