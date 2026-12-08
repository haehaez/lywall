<script lang="ts">
  // Menu de contexto simples, com submenus.
  import Icon from './Icon.svelte';
  type Item = { label: string; icon?: string; run?: () => void; checked?: boolean; danger?: boolean; sep?: boolean; sub?: { label: string; run: () => void; checked?: boolean }[] };
  let { x, y, items, onClose }: { x: number; y: number; items: Item[]; onClose: () => void } = $props();
  let el: HTMLDivElement;
  let open = $state<number | null>(null);
  let pos = $state({ x: 0, y: 0 });

  // vai para o <body>: dentro da parede infinita (com zoom) o "fixed" ficaria preso ao zoom
  $effect(() => {
    document.body.appendChild(el);
    // ao sair, só remove: religar no lugar antigo deixava o menu órfão
    return () => el.remove();
  });
  $effect(() => {
    const r = el.getBoundingClientRect();
    pos = { x: Math.min(x, innerWidth - r.width - 6), y: Math.min(y, innerHeight - r.height - 6) };
  });
  // fase de captura: tiles/parede que param a propagação não impedem de fechar
  $effect(() => {
    const out = (e: Event) => { if (!el.contains(e.target as Node)) onClose(); };
    // pointerdown, mousedown e contextmenu: o WebView2 nem sempre manda pointerdown para o botão direito
    const evs = ['pointerdown', 'mousedown', 'contextmenu', 'wheel'];
    evs.forEach((n) => document.addEventListener(n, out, true));
    return () => evs.forEach((n) => document.removeEventListener(n, out, true));
  });
  const run =(f?: () => void) => { onClose(); f?.(); };
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onClose()} onblur={onClose} />

<!-- clique direito no próprio menu não abre outro menu por baixo -->
<div class="cm" bind:this={el} role="menu" oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); }} style="left:{pos.x}px;top:{pos.y}px">
  {#each items as it, i}
    {#if it.sep}
      <hr />
    {:else if it.sub}
      <div class="row has" role="menuitem" tabindex="-1" onpointerenter={() => (open = i)}>
        <span class="ic"></span>{it.label}<span class="ar">›</span>
        {#if open === i}
          <div class="cm sub" role="menu">
            {#each it.sub as s}
              <button class="row" role="menuitemradio" aria-checked={!!s.checked} onclick={() => run(s.run)}>
                <span class="ic">{#if s.checked}<Icon name="check" size={14} />{/if}</span>{s.label}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {:else}
      <button class="row" class:danger={it.danger} role="menuitem" onpointerenter={() => (open = null)} onclick={() => run(it.run)}>
        <span class="ic">{#if it.icon}<Icon name={it.icon} size={14} />{/if}</span>{it.label}
      </button>
    {/if}
  {/each}
</div>

<style>
  .cm { animation: cmpop 0.14s var(--ease); transform-origin: top left;
    position: fixed; z-index: 3000; min-width: 210px; padding: 4px; background: var(--panel); border: 1px solid var(--line-2);
    border-radius: 10px; box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
  }
  .sub { position: absolute; left: calc(100% - 4px); top: -5px; }
  .row { position: relative; display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px; border: 0; background: none; border-radius: 6px; text-align: left; font-size: 12.5px; cursor: default; }
  .row:hover { background: var(--hover); }
  .row.danger { color: var(--danger); }
  .ic { width: 16px; display: inline-flex; color: var(--text-2); }
  .danger .ic { color: inherit; }
  .ar { margin-left: auto; color: var(--text-2); }
  hr { border: 0; border-top: 1px solid var(--line); margin: 4px 2px; }
  @keyframes cmpop { from { opacity: 0; transform: scale(0.97); } }
</style>
