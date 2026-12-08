<script lang="ts">
  // Aba Perfil: vínculo com a conta.
  import { onDestroy } from 'svelte';
  import Icon from './Icon.svelte';
  import {
    accountCancel, accountConnect, accountDisconnect, accountOpenSite, accountProfile, accountReopen, log,
    type AccountStatus,
  } from '../lib/api';
  import { elapsed, memberSince, plainBio, roomLine, statusInfo } from '../lib/account';
  import { DEFAULT_TOKENS, profileTheme, themeBackground } from '../lib/profileTheme';
  import { app, toast } from '../lib/state.svelte';
  import { inRoom, isHost, nameOf, room } from '../lib/room/room.svelte';

  type View = 'load' | 'none' | 'wait' | 'on' | 'err';
  let view = $state<View>('load');
  let st = $state<AccountStatus>({ connected: false, profile: null, offline: false });
  let errMsg = $state('');

  function apply(s: AccountStatus) {
    st = s;
    view = s.connected && s.profile ? 'on' : s.connected ? 'err' : 'none';
    if (view === 'err') errMsg = 'Sem internet e sem perfil salvo.';
  }

  // fechar a aba no meio do pedido cancela o servidor local
  onDestroy(() => { if (view === 'wait') accountCancel(); });

  $effect(() => {
    accountProfile().then(apply).catch((e) => { log('perfil: ' + e); view = 'none'; });
  });

  async function connect() {
    view = 'wait';
    try { apply(await accountConnect()); toast('Conta conectada.', 2500); }
    catch (e) {
      const m = String(e);
      if (m === 'cancelado') view = 'none';
      else { errMsg = m; view = 'err'; }
    }
  }
  async function disconnect() {
    await accountDisconnect().catch(() => {});
    apply({ connected: false, profile: null, offline: false });
    toast('Conta desconectada.', 2000);
  }

  const p = $derived(st.profile);
  // cores do tema: ver src/lib/profileTheme.ts
  const th = $derived(p ? profileTheme(p.theme_primary, p.theme_accent) : null);
  const cardStyle = $derived.by(() => {
    const t = th ? th.tokens : DEFAULT_TOKENS;
    const vars = ['surface-1', 'surface-3', 'surface-4', 'fg', 'fg-2', 'fg-muted', 'fg-subtle', 'fg-faint'].map((k) => `--${k}:${t[k]}`).join(';');
    return vars + ';background:' + (th ? themeBackground(th, 110) : t['surface-1']);
  });
  const badgeTitle = (b: { name: string; level: number }) => (/colecionador de skins/i.test(b.name) && b.level ? `${b.name} · Nível ${b.level}` : b.name);
  const bio = $derived(plainBio(p?.bio));
  const since = $derived(memberSince(p?.created_at));
  const stat = $derived(statusInfo(p?.status, st.offline));

  // quem está na sala comigo (foto vem da lista de amigos, já em data:)
  const mates = $derived(room.peers.map((id) => {
    const f = room.friends.find((x) => x.id === id);
    return { id, name: nameOf(id), avatar: f?.avatar ?? null };
  }));
  let now = $state(Date.now());
  $effect(() => { const t = setInterval(() => (now = Date.now()), 30_000); return () => clearInterval(t); });

  let busy = $state(false);
  async function refresh() {
    busy = true;
    try { apply(await accountProfile()); } catch (e) { toast(String(e)); }
    busy = false;
  }
</script>

{#if view === 'load'}
  <div class="center"><div class="spin"></div></div>
{:else if view === 'none'}
  <div class="center">
    <div class="link"><div class="ly"><span class="mark">LY</span></div><span class="mut"><Icon name="swap" /></span><div class="ly conta">ID</div></div>
    <b class="h">Conecte sua conta</b>
    <p class="mut">Seu perfil aparece aqui. O resto do LY(wall) funciona sem conta.</p>
    <button class="btn primary full" onclick={connect}>Conectar conta<Icon name="external" /></button>
    <p class="dim">Você entra no navegador. O LY(wall) não vê sua senha.</p>
  </div>
{:else if view === 'wait'}
  <div class="center">
    <div class="spin"></div>
    <b class="h">Autorize no navegador</b>
    <p class="mut">Esta aba atualiza sozinha.</p>
    <button class="btn full" onclick={() => accountReopen().catch((e) => toast(String(e)))}>Abrir o navegador de novo</button>
    <button class="btn full ghost" onclick={() => accountCancel()}>Cancelar</button>
  </div>
{:else if view === 'err'}
  <div class="center">
    <div class="err"><Icon name="x" size={22} /></div>
    <b class="h">Não foi possível conectar</b>
    <p class="mut">{errMsg || 'O pedido expirou ou foi recusado.'}</p>
    <button class="btn primary full" onclick={connect}>Tentar de novo</button>
  </div>
{:else if p}
  <div class="col">
    {#if st.offline}<p class="dim">Sem internet: mostrando o último perfil salvo.</p>{/if}
    <div class="card" class:light={th?.light} style={cardStyle}>
      <div class="banner">{#if p.banner}<img src={p.banner} alt="" />{/if}
        {#if p.about}<div class="about">{p.about}<i class="b1"></i><i class="b2"></i></div>{/if}
      </div>
      <div class="body">
        <div class="av">{#if p.avatar}<img src={p.avatar} alt="" />{:else}<span class="ini">{(p.display_name || p.username).slice(0, 1).toUpperCase()}</span>{/if}<i class="dot {stat.cls}" title={stat.label}></i></div>
        <div class="name">{p.display_name || p.username}</div>
        <div class="at">
          <span class="u">@{p.username}<i class="sep">•</i><span class="st">{stat.label}</span></span>
          {#if p.badges.length}
            <div class="badges">
              {#each p.badges.slice(0, 4) as b (b.id)}
                <span class="bd" title={badgeTitle(b)}>{#if b.icon}<img src={b.icon} alt={b.name} />{:else}<em>{b.name.slice(0, 1)}</em>{/if}</span>
              {/each}
              {#if p.badges.length > 4}<span class="bd more" title={p.badges.slice(4).map((b) => b.name).join(', ')}>+{p.badges.length - 4}</span>{/if}
            </div>
          {/if}
        </div>
        {#if inRoom()}
          <button class="room" onclick={() => (app.panel = 'room')} title="Abrir a aba Sala">
            <Icon name="users" size={16} />
            <span class="rt"><b>{roomLine(mates.map((m) => m.name), isHost())}</b><small>{elapsed(now - room.since)}</small></span>
            <span class="mates">
              {#each mates.slice(0, 3) as m (m.id)}<span class="mate" title={m.name}>{#if m.avatar}<img src={m.avatar} alt="" />{:else}{m.name.slice(0, 1).toUpperCase()}{/if}</span>{/each}
              {#if mates.length > 3}<span class="mate more">+{mates.length - 3}</span>{/if}
            </span>
          </button>
        {/if}
        {#if bio}<p class="bio">{bio}</p>{/if}
        {#if since}<div class="meta">Membro desde <b>{since}</b></div>{/if}
      </div>
    </div>
    <div class="row">
      <button class="btn grow main" onclick={() => accountOpenSite()}><Icon name="external" size={14} />Abrir o site</button>
      <button class="btn grow" onclick={refresh} disabled={busy}><Icon name="refresh" size={14} />Atualizar</button>
    </div>
    <button class="btn full ghost danger" onclick={disconnect}><Icon name="logout" size={14} />Desconectar</button>
  </div>
{/if}

<style>
  .center { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 14px; min-height: 100%; padding: 10px 0; }
  .col { display: flex; flex-direction: column; gap: 14px; }
  .h { font-size: 15px; }
  p { margin: 0; }
  .mut { color: var(--text-2); display: inline-flex; }
  .dim { color: var(--text-3); font-size: 11.5px; }
  .full { width: 100%; justify-content: center; height: 34px; }
  .ghost { border-color: transparent; color: var(--text-2); }
  .danger { color: var(--danger); }
  .link { display: flex; align-items: center; gap: 12px; }
  .ly { width: 52px; height: 52px; border-radius: 14px; display: grid; place-items: center; background: #101215; border: 1px solid var(--line-2); }
  .mark { font: 800 22px/1 'Segoe UI', sans-serif; letter-spacing: -0.05em; background: var(--holo-d); -webkit-background-clip: text; background-clip: text; color: transparent; filter: saturate(1.5); padding-right: 0.05em; }
  .cord { background: linear-gradient(180deg, #fff 0%, #eef0f3 20%, #d3d5db 42%, #b8bbc3 58%, #cdd0d6 78%, #f1f2f5 100%); color: #151515; font: 800 22px 'Segoe UI', sans-serif; letter-spacing: -0.05em; }
  .spin { width: 34px; height: 34px; border-radius: 50%; border: 3px solid var(--line); border-top-color: var(--accent); animation: s 0.9s linear infinite; }
  @keyframes s { to { transform: rotate(1turn); } }
  .err { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 107, 122, 0.12); color: var(--danger); }
  /* cartão de perfil */
  .card { position: relative; width: 100%; max-width: 312px; align-self: center; border-radius: 16px; overflow: hidden; color: var(--fg); font-family: 'LY Sans', Arial, sans-serif; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 12px 32px rgba(0, 0, 0, 0.45); user-select: text; }
  .banner { position: relative; height: 110px; background: linear-gradient(135deg, #3a3a3a, #242424, #1a1a1a); }
  .banner img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .about {
    position: absolute; left: 108px; right: 16px; bottom: 10px; max-height: 64px; overflow: hidden;
    padding: 8px 12px; border-radius: 16px; font-size: 12px; line-height: 16px; color: var(--fg-2);
    background: color-mix(in srgb, var(--surface-4) 95%, transparent); box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 8px 24px rgba(0, 0, 0, 0.4);
    overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  }
  .about i { position: absolute; border-radius: 50%; background: inherit; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1); }
  .about .b1 { width: 10px; height: 10px; left: -6px; bottom: -4px; }
  .about .b2 { width: 6px; height: 6px; left: -13px; bottom: -9px; }
  .body { padding: 0 16px 16px; }
  .av { position: relative; width: 92px; height: 92px; margin-top: -46px; padding: 6px; box-sizing: border-box; border-radius: 50%; background: var(--surface-1); }
  .av img, .ini { width: 80px; height: 80px; border-radius: 50%; object-fit: cover; display: block; }
  .ini { display: grid; place-items: center; background: #3f3f46; color: #fff; font-size: 30px; font-weight: 600; }
  .dot { position: absolute; right: 7px; bottom: 7px; width: 12px; height: 12px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--surface-1); background: var(--c); transform: scale(1.6); transform-origin: center; }
  .online { --c: #22c55e; } .idle { --c: #facc15; } .dnd { --c: #ef4444; } .offline { --c: #71717a; }
  .name { margin-top: 8px; font-size: 20px; line-height: 28px; font-weight: 600; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .at { display: flex; align-items: center; gap: 8px; min-height: 24px; margin-top: 4px; }
  .u { flex: 1; min-width: 0; font-size: 14px; line-height: 20px; color: var(--fg-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sep { font-style: normal; color: var(--fg-faint); margin: 0 5px; }
  .st { color: var(--fg-subtle); }
  .badges { flex: none; display: flex; gap: 2px; padding: 2px; border-radius: 8px; background: rgba(255, 255, 255, 0.04); box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.06); }
  .light .badges { background: rgba(20, 20, 22, 0.82); }
  .bd { width: 28px; height: 28px; border-radius: 6px; display: grid; place-items: center; transition: transform 0.15s, background 0.15s; }
  .bd:hover { transform: scale(1.1); background: rgba(255, 255, 255, 0.06); }
  .bd img { width: 20px; height: 20px; object-fit: contain; }
  .bd em { font-style: normal; font-size: 11px; font-weight: 600; color: #e4e4e7; }
  .bd.more { width: auto; padding: 0 4px; font-size: 12px; font-weight: 600; color: #a1a1aa; }
  .room {
    width: 100%; margin-top: 12px; display: flex; align-items: center; gap: 8px; padding: 10px 12px; text-align: left;
    font: inherit; color: var(--fg); background: var(--surface-3); border: 0; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.04); border-radius: 12px; cursor: pointer;
  }
  .room:hover { box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14); }
  .room :global(svg) { color: var(--fg-2); flex: none; }
  .rt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .rt b { font-size: 14px; line-height: 20px; font-weight: 600; color: var(--fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rt small { font-size: 12px; color: var(--fg-subtle); }
  .mates { display: flex; padding-left: 6px; }
  .mate { width: 24px; height: 24px; margin-left: -6px; border-radius: 50%; border: 2px solid var(--surface-3); background: #3f3f46; overflow: hidden; display: grid; place-items: center; font-size: 10px; color: #fff; }
  .mate img { width: 100%; height: 100%; object-fit: cover; }
  .bio { margin-top: 12px; font-size: 12px; line-height: 1.625; color: var(--fg-2); white-space: pre-line; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .meta { margin-top: 12px; font-size: 12px; color: var(--fg-subtle); }
  .meta b { font-weight: 600; color: var(--fg-muted); }
  .row { display: flex; gap: 6px; }
  .grow { flex: 1; justify-content: center; height: 34px; gap: 6px; }
  .main { border-color: #c7b6f5; }
  .danger { gap: 6px; }
</style>
