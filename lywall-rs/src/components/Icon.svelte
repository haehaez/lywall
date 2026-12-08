<script lang="ts">
  // Ícones de traço (24×24). Só os que o app usa.
  // traço padrão 2; `weight` engrossa onde precisa
  let { name, size = 16, weight = 2 }: { name: string; size?: number; weight?: number } = $props();
  const P: Record<string, string> = {
    plus: 'M12 5v14M5 12h14',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
    external:'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
    swap: 'M7 7h12l-3.5-3.5M17 17H5l3.5 3.5',
    text: 'M5 7V5h14v2M12 5v14M9 19h6',
    layout: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    free: 'M5 9l-2 3 2 3M9 5l3-2 3 2M15 19l-3 2-3-2M19 9l2 3-2 3M3 12h18M12 3v18',
    bookmark: 'M7 4h10v16l-5-4-5 4z',
    clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    metro: 'M9 3h6l4 18H5zM12 17l5-11M8 14h8',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4L10.7 6a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.3 2.5h4l.3-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4z',
    trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
    x: 'M6 6l12 12M18 6L6 18',
    play: 'M7 4l13 8-13 8z',
    pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
    stop: 'M6 6h12v12H6z',
    volume: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
    mute: 'M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6',
    zoomin: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-6-6M7 10h6M10 7v6',
    zoomout: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-6-6M7 10h6',
    minus: 'M5 12h14',
    dots: 'M5 12h.01M12 12h.01M19 12h.01',
    grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
    redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
    clear: 'M4 20h16M7 16l9-9 3 3-9 9H7z',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    home: 'M4 11l8-7 8 7M6 9.5V20h4.5v-5h3v5H18V9.5',
    map:'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
    expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
    upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
    download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
    check: 'M5 12l5 5 9-10',
    copy: 'M9 9h10v10H9zM5 15V5h10',
    film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4',
    pipette: 'M14 6l4 4M16.5 3.5a2.1 2.1 0 0 1 3 3L17 9l-2-2zM15 8l-9 9-2 3 3-2 9-9',
    sparkle:'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z',
    wave: 'M3 12c2-4 4-4 6 0s4 4 6 0 4-4 6 0',
    bgbox: 'M4 6h16v12H4zM8 10h8M8 14h5',
    worm: 'M4 18c3 0 3-6 6-6s3 6 6 6 2-8 4-12M20 6h.01',
    size: 'M4 7V5h10v2M9 5v14M7 19h4M14 12v-1h6v1M17 11v8M16 19h2',
  };
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={name === 'grip' || name === 'dots' ? Math.max(4, weight * 2) : weight} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={P[name] || ''} />
</svg>
