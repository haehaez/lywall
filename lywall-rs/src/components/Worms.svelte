<script lang="ts">
  // Linha "minhoca" de cada texto até o vídeo/imagem (mais próximo ou escolhido) e rastro de partículas.
  // Desenho imperativo num laço de animação (muda a cada quadro, sem passar pelo Svelte).
  import { app, featOff, NUM } from '../lib/state.svelte';
  import { anchors, homes, nearest, pathD, r1, spawnAt, step, type P, type R } from '../lib/worm';
  import { textColors } from '../lib/fx';
  import type { Box } from '../lib/layout';
  import type { TextTile } from '../lib/types';

  let { boxes, W, H }: { boxes: Record<string, Box>; W: number; H: number } = $props();
  let svg: SVGSVGElement;
  let layer: HTMLDivElement;

  const NS = 'http://www.w3.org/2000/svg';
  interface St { g: SVGGElement; sh: SVGPathElement; pa: SVGPathElement; ring: SVGCircleElement; dot: SVGCircleElement; dot2: SVGCircleElement; pts: P[] | null; side: number; acc: number; trail: HTMLDivElement | null }
  const st = new Map<string, St>();
  const mk = <K extends keyof SVGElementTagNameMap>(n: K, a: Record<string, string> = {}) => {
    const e = document.createElementNS(NS, n);
    for (const k in a) e.setAttribute(k, a[k]);
    return e;
  };
  function stateOf(id: string): St {
    let s = st.get(id);
    if (s) return s;
    const g = mk('g'), sh = mk('path', { class: 'wsh' }), pa = mk('path', { class: 'wln' }), ring = mk('circle', { class: 'wrg', r: '6' }), dot = mk('circle', { class: 'wdt', r: '4' }), dot2 = mk('circle', { class: 'wdt', r: '4' });
    dot2.style.display = 'none';
    g.append(sh, pa, ring, dot, dot2); svg.appendChild(g);
    s = { g, sh, pa, ring, dot, dot2, pts: null, side: Math.random() < 0.5 ? -1 : 1, acc: 0, trail: null };
    st.set(id, s);
    return s;
  }
  function drop(id: string, s: St) { s.g.remove(); s.trail?.remove(); st.delete(id); }

  // valores lidos a cada quadro (sem reatividade dentro do laço)
  let cur: { boxes: Record<string, Box>; W: number; H: number } = { boxes: {}, W: 0, H: 0 };
  $effect.pre(() => { cur = { boxes, W, H }; });

  // só anima quando há o que desenhar: sem linhas nem rastro, o laço fica parado
  const needed = $derived(!featOff('minhoca') && app.tiles.some((t) => (t.type === 'text' ? t.link !== 'off' || t.trail === 'on' : t.type === 'media' && !!t.links?.length)));

  $effect(() => {
    if (!needed) return;
    let raf = 0, last = 0;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(60, Math.max(1, now - last)) : 16.7; last = now;
      if (document.hidden) return;
      const off = featOff('minhoca');
      const list = off ? [] : app.tiles.filter((t): t is TextTile => t.type === 'text' && (t.link !== 'off' || t.trail === 'on'));
      // linhas entre arquivos (ligadas pelo menu do botão direito): de centro a centro
      const { boxes: bx, W: w, H: h } = cur;
      const pairs: { key: string; a: R; b: R }[] = [];
      if (!off) {
        for (const t of app.tiles) {
          if (t.type !== 'media' || !t.links?.length || !bx[t.id]) continue;
          for (const o of t.links) if (bx[o]) pairs.push({ key: `l:${t.id}:${o}`, a: { l: bx[t.id].x, t: bx[t.id].y, w: bx[t.id].w, h: bx[t.id].h }, b: { l: bx[o].x, t: bx[o].y, w: bx[o].w, h: bx[o].h } });
        }
      }
      const ids = new Set([...list.map((t) => t.id), ...pairs.map((p) => p.key)]);
      for (const [id, s] of st) if (!ids.has(id)) drop(id, s);
      if (!list.length && !pairs.length) return;
      const calm = reduce.matches, I = Math.min(10, Math.max(0, NUM('minhocaInt', 5))) / 5, f = Math.min(3, dt / 16.7);
      for (const p of pairs) {
        const s = stateOf(p.key), ca = { x: p.a.l + p.a.w / 2, y: p.a.t + p.a.h / 2 }, cb = { x: p.b.l + p.b.w / 2, y: p.b.t + p.b.h / 2 };
        const a = { s: ca, e: cb };
        s.g.style.display = '';
        const hs = homes(a, s.side, calm ? 0 : now, calm ? 0 : 6 * I);
        if (!s.pts || calm) s.pts = hs.map((q) => ({ x: q.x, y: q.y, vx: 0, vy: 0 })); else step(s.pts, hs, f);
        const d = pathD(s.pts);
        s.pa.setAttribute('d', d); s.sh.setAttribute('d', d);
        s.pa.style.stroke = s.dot.style.fill = s.dot2.style.fill = s.ring.style.stroke = '#cbbdef';
        s.pa.style.strokeDashoffset = s.sh.style.strokeDashoffset = String(calm || I <= 0 ? 0 : -(now * 0.03 * I) % 28);
        s.dot.setAttribute('cx', String(r1(cb.x))); s.dot.setAttribute('cy', String(r1(cb.y)));
        s.dot2.style.display = ''; s.dot2.setAttribute('cx', String(r1(ca.x))); s.dot2.setAttribute('cy', String(r1(ca.y)));
        s.ring.style.opacity = '0';
      }
      if (!list.length) return;
      const cands = app.tiles.filter((t) => t.type === 'media' && bx[t.id]).map((t) => ({ id: t.id, r: { l: bx[t.id].x, t: bx[t.id].y, w: bx[t.id].w, h: bx[t.id].h } as R }));
      for (const t of list) {
        const s = stateOf(t.id);
        const B: R = { l: t.rect.x * w, t: t.rect.y * h, w: t.rect.w * w, h: t.rect.h * h };
        const [c1, c2 = c1] = textColors(t.fx, t.pal, t.color, t.color2);
        let a = null;
        if (t.link !== 'off') {
          const fixed = t.link === 'fix' && t.linkTo ? cands.find((c) => c.id === t.linkTo) : null;
          if (fixed) a = anchors(B, fixed.r);
          else {
            // "mais próximo": ignora o tile que está embaixo da caixa (no modo preencher sempre há um)
            const tg = nearest(B, cands.filter((c) => anchors(B, c.r)));
            if (tg) a = anchors(B, tg.r);
          }
        }
        if (!a) { s.g.style.display = 'none'; s.pts = null; }
        else {
          s.g.style.display = '';
          const hs = homes(a, s.side, calm ? 0 : now, calm ? 0 : 6 * I);
          if (!s.pts || calm) s.pts = hs.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0 })); else step(s.pts, hs, f);
          const d = pathD(s.pts);
          s.pa.setAttribute('d', d); s.sh.setAttribute('d', d);
          s.pa.style.stroke = c1; s.dot.style.fill = c1; s.ring.style.stroke = c1;
          const dash = calm || I <= 0 ? 0 : -(now * 0.03 * I) % 28;
          s.pa.style.strokeDashoffset = s.sh.style.strokeDashoffset = String(dash);
          s.dot.setAttribute('cx', String(r1(a.e.x))); s.dot.setAttribute('cy', String(r1(a.e.y)));
          s.ring.setAttribute('cx', String(r1(a.e.x))); s.ring.setAttribute('cy', String(r1(a.e.y)));
          const ph = calm ? 0.35 : (now % 1700) / 1700;
          s.ring.setAttribute('r', String(r1(4.5 + 10 * ph))); s.ring.style.opacity = String(calm ? 0.45 : r1((1 - ph) * 0.85));
        }
        // rastro atrás da caixa
        if (t.trail !== 'on' || calm || I <= 0) { if (s.trail) { s.trail.remove(); s.trail = null; } continue; }
        if (!s.trail) { s.trail = document.createElement('div'); s.trail.className = 'wtrail'; layer.appendChild(s.trail); }
        const L = s.trail, ls = L.style;
        ls.left = B.l + 'px'; ls.top = B.t + 'px'; ls.width = B.w + 'px'; ls.height = B.h + 'px'; ls.zIndex = String(99 + t.zi);
        s.acc += dt;
        const every = 520 / I;
        while (s.acc >= every) {
          s.acc -= every;
          if (L.childElementCount >= 16) continue;
          const p = spawnAt(B.w, B.h, Math.random), dist = (22 + Math.random() * 30) * (0.6 + I * 0.4), sz = 2.5 + Math.random() * 3, pc = Math.random() < 0.6 ? c1 : c2;
          const e = document.createElement('span'); e.className = 'wp';
          e.style.cssText = `left:${r1(p.x)}px;top:${r1(p.y)}px;width:${r1(sz)}px;height:${r1(sz)}px;background:${pc};box-shadow:0 0 6px ${pc};--dx:${r1(p.nx * dist)}px;--dy:${r1(p.ny * dist)}px;animation-duration:${r1(1.6 + Math.random())}s`;
          e.addEventListener('animationend', () => e.remove());
          L.appendChild(e);
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); for (const [id, s] of st) drop(id, s); };
  });
</script>

<div class="wl" bind:this={layer}></div>
<svg class="worms" bind:this={svg} aria-hidden="true"></svg>

<style>
  .wl { position: absolute; inset: 0; pointer-events: none; z-index: 99; }
  .worms { z-index: 2000; }
</style>
