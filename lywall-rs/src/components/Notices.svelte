<script lang="ts">
  // Avisos da configuração remota (cartões, manutenção, caixa de aviso estilizada) e aviso rápido (toast).
  import { app, NUM } from '../lib/state.svelte';
  import { storeGet, storeSet } from '../lib/api';
  import { fxVars } from '../lib/fx';
  import type { Notice } from '../lib/types';

  const TZ_BR = 'America/Sao_Paulo';
  const TZ_ME = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  const hora = (iso: string, tz?: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const janela = (s: string, e: string, pre: string) => pre + hora(s, TZ_BR) + ' até ' + hora(e, TZ_BR) + ' (Brasília) · das ' + hora(s, TZ_ME) + ' até ' + hora(e, TZ_ME) + ' no seu horário local';
  const BK: Record<string, string> = { atualizacao: 'Atualização prevista', manutencao: 'Manutenção', evento: 'Evento' };

  let now = $state(Date.now());
  $effect(() => { const iv = setInterval(() => (now = Date.now()), 30000); return () => clearInterval(iv); });

  let seen = $state<string[]>([]);
  let dismissed = $state<string[]>([]);
  const shownTempo = new Set<string>();
  const session = new Set<string>();
  $effect(() => { storeGet<string[]>('seen_notices').then((a) => (seen = Array.isArray(a) ? a : [])); });

  const visible = $derived.by(() => {
    const out: Notice[] = [];
    for (const n of app.cfg?.notices || []) {
      if (!n?.id || dismissed.includes(n.id)) continue;
      if (n.kind === 'expira' && (!n.expires || Date.parse(n.expires) <= now)) continue;
      if (n.once && seen.includes(n.id) && !session.has(n.id)) continue;
      if (n.kind === 'tempo' && shownTempo.has(n.id) && !session.has(n.id)) continue;
      out.push(n);
    }
    return out;
  });
  // marca "visto" e programa o sumiço dos avisos de tempo
  $effect(() => {
    for (const n of visible) {
      if (session.has(n.id)) continue;
      session.add(n.id);
      if (n.once && !seen.includes(n.id)) { seen = [...seen, n.id].slice(-100); storeSet('seen_notices', seen); }
      if (n.kind === 'tempo') { shownTempo.add(n.id); setTimeout(() => (dismissed = [...dismissed, n.id]), (Number(n.seconds) || 8) * 1000); }
    }
  });

  const maint = $derived.by(() => {
    const m = app.cfg?.maintenance;
    if (!m?.start || !m.end) return null;
    const s = Date.parse(m.start), e = Date.parse(m.end);
    if (!(s > 0 && e > s) || now >= e) return null;
    const ativo = now >= s, lead = NUM('maintLeadMin', 0);
    if (!ativo && lead > 0 && s - now > lead * 60000) return null;
    return { ativo, text: m.text || (ativo ? 'O app está offline por enquanto. Volte em instantes.' : 'O app vai ficar offline nesse período.'), when: janela(m.start, m.end, 'offline das ') };
  });

  const banner = $derived.by(() => {
    const b = app.cfg?.banner;
    if (!b || !b.text || !BK[b.kind] || (b.window && Date.parse(b.window.end) <= now)) return null;
    const w = b.window && Date.parse(b.window.start) > 0 && Date.parse(b.window.end) > Date.parse(b.window.start)
      ? janela(b.window.start, b.window.end, b.kind === 'evento' ? 'das ' : 'offline das ') : '';
    return { kind: BK[b.kind], text: b.text, fx: fxVars(b.style || {}), w };
  });
</script>

{#if maint?.ativo}
  <div class="block">
    <div class="mcard on"><b>Em manutenção</b><p>{maint.text}</p><small>{maint.when}</small></div>
  </div>
{/if}

<div class="layer">
  {#if banner}
    <div class="banner">
      <div class="k">{banner.kind}</div>
      <div class="t {banner.fx.cls}" style={banner.fx.style}>{banner.text}</div>
      {#if banner.w}<div class="w">{banner.w}</div>{/if}
    </div>
  {/if}
  {#if maint && !maint.ativo}
    <div class="mcard"><b>Manutenção programada</b><p>{maint.text}</p><small>{maint.when}</small></div>
  {/if}
  {#each visible as n (n.id)}
    <div class="card">
      <b>{n.title || 'Aviso'}</b><span>{n.text || ''}</span>
      <button onclick={() => (dismissed = [...dismissed, n.id])} aria-label="Fechar">✕</button>
    </div>
  {/each}
</div>

{#key app.toast.key}
  {#if app.toast.msg}<div class="toast" role="status">{app.toast.msg}</div>{/if}
{/key}

<style>
  .layer { position: fixed; right: 14px; bottom: 14px; display: flex; flex-direction: column; gap: 8px; z-index: 900; max-width: 360px; pointer-events: none; }
  .layer > * { pointer-events: auto; }
  .card, .mcard, .banner { background: var(--panel); border: 1px solid var(--line-2); border-radius: 10px; padding: 10px 34px 10px 12px; position: relative; box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45); display: flex; flex-direction: column; gap: 3px; }
  .card b, .mcard b { font-size: 12.5px; }
  .card span, .mcard p { color: var(--text-2); font-size: 12px; margin: 0; line-height: 1.4; }
  .card button { position: absolute; top: 6px; right: 6px; border: 0; background: none; color: var(--text-2); width: 22px; height: 22px; border-radius: 5px; }
  .card button:hover { background: var(--hover); }
  .mcard { border-color: rgba(255, 180, 84, 0.45); padding-right: 12px; }
  .mcard small, .banner .w { color: var(--text-3); font-size: 11px; }
  .banner { padding-right: 12px; }
  .banner .k { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--text-3); }
  .banner .t { font-size: 18px; font-weight: 700; }
  .block { position: fixed; inset: var(--bar-h) 0 0 0; background: rgba(8, 9, 11, 0.86); display: flex; align-items: center; justify-content: center; z-index: 4000; }
  .block .mcard.on { max-width: 420px; padding: 18px 20px; text-align: center; align-items: center; }
  .toast {
    position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 5000; background: rgba(23, 26, 31, 0.96);
    border: 1px solid var(--line-2); border-radius: 10px; padding: 9px 14px; font-size: 12.5px; white-space: pre-line; text-align: center;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.5); animation: tin 0.16s ease-out; pointer-events: none; max-width: 70vw;
  }
  @keyframes tin { from { opacity: 0; transform: translate(-50%, 6px); } }
</style>
