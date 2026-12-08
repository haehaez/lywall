<script lang="ts">
  // A parede: calcula a posição de cada tile conforme o layout e desenha mídias, textos e linhas.
  import { app, media, texts, TXT } from '../lib/state.svelte';
  import { fillLayout, gridLayout, stageBox, toBox, type Box } from '../lib/layout';
  import { CAM0, fitAll, zoomAt } from '../lib/camera';
  import Minimap from './Minimap.svelte';
  import MediaTileView from './MediaTile.svelte';
  import TextBox from './TextBox.svelte';
  import Worms from './Worms.svelte';
  import Icon from './Icon.svelte';

  let { onAdd }: { onAdd: () => void } = $props();

  let el: HTMLDivElement;
  let OW = $state(0), OH = $state(0);
  const GAP = 4;

  $effect(() => {
    const ro = new ResizeObserver(() => { OW = el.clientWidth; OH = el.clientHeight; app.W = OW; app.H = OH; });
    ro.observe(el);
    return () => ro.disconnect();
  });

  // Na sala, todos usam o mesmo formato de parede (o do dono): sobra uma faixa escura se a janela for diferente.
  const stage = $derived(stageBox(OW, OH, app.stage));
  const W = $derived(stage.w), H = $derived(stage.h);
  $effect(() => { app.SW = W; app.SH = H; });

  /* ---------- parede infinita (só no Livre) ---------- */
  const free = $derived(app.mode === 'free');
  const cam = $derived(free ? app.cam : CAM0);
  let panning: { x: number; y: number; cx: number; cy: number; id: number } | null = $state(null);
  const isBg = (t: EventTarget | null) => t === el || (t as HTMLElement)?.classList?.contains('stage') || (t as HTMLElement)?.classList?.contains('world');
  function onDown(e: PointerEvent) {
    if (!free || app.picking) return;
    // fundo com o botão esquerdo, ou o botão do meio em qualquer lugar
    if (!(e.button === 1 || (e.button === 0 && isBg(e.target)))) return;
    e.preventDefault();
    app.selected = null;
    panning = { x: e.clientX, y: e.clientY, cx: app.cam.x, cy: app.cam.y, id: e.pointerId };
    el.setPointerCapture(e.pointerId);
  }
  function onMove(e: PointerEvent) {
    if (!panning || e.pointerId !== panning.id) return;
    app.cam = { ...app.cam, x: panning.cx + e.clientX - panning.x, y: panning.cy + e.clientY - panning.y };
  }
  const onUp = () => (panning = null);
  function onWheel(e: WheelEvent) {
    if (!free) return;
    const r = el.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      // Ctrl + rodinha: zoom da parede em volta do mouse (o zoom do vídeo continua na rodinha sozinha)
      e.preventDefault(); e.stopPropagation();
      const k = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0035);
      app.cam = zoomAt(app.cam, k, e.clientX - r.left - stage.x, e.clientY - r.top - stage.y);
    } else if (isBg(e.target)) {
      // rodinha no fundo: anda (Shift = para os lados)
      e.preventDefault();
      const dx = e.shiftKey ? e.deltaY : e.deltaX, dy = e.shiftKey ? 0 : e.deltaY;
      app.cam = { ...app.cam, x: app.cam.x - dx, y: app.cam.y - dy };
    }
  }
  const rectsOf = () => [...mediaList.map((t) => t.rect), ...textList.map((t) => t.rect)].filter((r): r is NonNullable<typeof r> => !!r);
  export function fitView() { app.cam = fitAll(rectsOf(), W, H); }
  export function resetView() { app.cam = { ...CAM0 }; }

  const mediaList = $derived(media());
  const textList = $derived(texts());

  /** caixa de cada mídia, por id */
  const boxes = $derived.by(() => {
    const out: Record<string, Box> = {};
    if (!W || !H) return out;
    const asp = mediaList.map((t) => (t.type === 'media' ? t.asp : t.state.asp) || 16 / 9);
    if (app.mode === 'free') {
      mediaList.forEach((t, i) => {
        out[t.id] = t.rect ? toBox(t.rect, W, H) : { x: (i % 4) * W * 0.25, y: Math.floor(i / 4) * H * 0.3, w: W * 0.24, h: H * 0.28 };
      });
    } else {
      const bx = (app.mode === 'grid' ? gridLayout : fillLayout)(asp, W, H, GAP);
      mediaList.forEach((t, i) => (out[t.id] = bx[i]));
    }
    return out;
  });

  /** posições atuais em frações (usado ao trocar para o modo livre) */
  export function rects() {
    const r: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const [id, b] of Object.entries(boxes)) r[id] = { x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H };
    return r;
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="wall" bind:this={el} class:picking={!!app.picking} class:linking={!!app.linking} class:free class:panning={!!panning}
  onpointerdown={onDown} onpointermove={onMove} onpointerup={onUp} onpointercancel={onUp} onwheel={onWheel}>
 <div class="stage" class:framed={!!app.stage} class:inf={free} style="left:{stage.x}px;top:{stage.y}px;width:{stage.w}px;height:{stage.h}px">
  <div class="world" style="transform:translate({cam.x}px,{cam.y}px) scale({cam.z})">
  {#each mediaList as t (t.id)}
    {#if boxes[t.id]}
      <MediaTileView tile={t} box={boxes[t.id]} {W} {H} />
    {/if}
  {/each}

  <Worms boxes={boxes} {W} {H} />

  {#each textList as t (t.id)}
    <TextBox tile={t} {W} {H} />
  {/each}
  </div>
 </div>

  {#if free && app.tiles.length}
    <Minimap rects={rectsOf()} cam={app.cam} {W} {H} onfit={fitView} onreset={resetView}
      onjump={(c) => (app.cam = c)} />
  {/if}

  {#if !app.tiles.length}
    <div class="empty">
      <div class="logo" title="LY(wall)"><b>LY</b><span>(wall)</span></div>
      <h1>{TXT('empty.title', 'Solte seus vídeos e imagens aqui')}</h1>
      <p class="fmt"><span>{TXT('empty.fmt1', 'mp4 · gif · webm')}</span><span>{TXT('empty.fmt2', 'png · jpg · webp')}</span></p>
      <button class="btn solid" onclick={onAdd}><Icon name="plus" />{TXT('empty.pick', 'Escolher arquivos')}</button>
      <small>Pastas também funcionam. Ctrl+V cola imagens.</small>
    </div>
  {/if}
</div>

<style>
  .wall { position: relative; flex: 1; min-width: 0; overflow: hidden; background: var(--bg); isolation: isolate; }
  .wall.picking, .wall.linking { cursor: crosshair; }
  .stage { position: absolute; }
  .stage.inf { overflow: visible; }
  .world { position: absolute; inset: 0; transform-origin: 0 0; }
  .wall.free { cursor: default; }
  .wall.panning { cursor: grabbing; }
  .wall.panning :global(*) { cursor: grabbing !important; }
  .stage.framed { outline: 1px solid var(--line); background: var(--bg); }
  .wall:has(.framed) { background: #040506; }
  .empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; text-align: center; }
  /* logo: LY (fonte pesada do sistema) com o degradê; "(wall)" aparece ao passar o mouse */
  .logo { position: relative; display: flex; align-items: baseline; justify-content: center; font-size: clamp(76px, 12vw, 132px); line-height: 1; margin-bottom: 4px; }
  .logo b {
    font-family: 'Segoe UI', system-ui, sans-serif; font-weight: 800; letter-spacing: -0.05em; padding-right: 0.05em;
    background: var(--holo-d); -webkit-background-clip: text; background-clip: text; color: transparent;
  }
  .logo span {
    position: absolute; left: 100%; bottom: 0.28em; margin-left: 0.12em; font-size: 0.22em; font-weight: 500; letter-spacing: 0.06em;
    color: var(--text-3); white-space: nowrap; opacity: 0; transform: translateX(-6px); transition: opacity 0.35s ease, transform 0.35s ease;
  }
  .logo:hover span { opacity: 1; transform: none; }
  .empty { pointer-events: none; }
  .empty .logo, .empty :global(.btn) { pointer-events: auto; }
  h1 { font-size: clamp(16px, 2.2vw, 22px); font-weight: 500; letter-spacing: -0.01em; margin: 8px 0 0; }
  .empty :global(.btn.solid) { height: 38px; padding: 0 18px; font-size: 14px; border-radius: 8px; }
  .fmt { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 8px; color: var(--text-3); font-family: 'JetBrains Mono', monospace; font-size: 11.5px; }
  small { color: var(--text-3); margin-top: 6px; }
</style>
