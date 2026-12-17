<script lang="ts" module>
	// HolyArrsDev: the player's own icons, on the app's 24 by 24 grid (kept here, not in the shared Icon set).
	// Filled ones (play, pause) draw solid; the 10s carry their number.
	const shapes = {
		play: { d: 'M7.5 4.8v14.4L19.5 12z', fill: true },
		pause: { d: 'M6.5 5h3.8v14H6.5zM13.7 5h3.8v14h-3.8z', fill: true },
		back10: { d: 'M5 12a7 7 0 1 0 2.1-5M6.6 3.6v3.6h3.6', ten: true },
		forward10: { d: 'M19 12a7 7 0 1 1-2.1-5M17.4 3.6v3.6h-3.6', ten: true },
		volume: { d: 'M4 9.5h3.4L12 5.6v12.8l-4.6-3.9H4zM15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.6 7.6 0 0 1 0 10.8' },
		volumeLow: { d: 'M4 9.5h3.4L12 5.6v12.8l-4.6-3.9H4zM15.5 9.2a4 4 0 0 1 0 5.6' },
		muted: { d: 'M4 9.5h3.4L12 5.6v12.8l-4.6-3.9H4zM16 9.5l5 5M21 9.5l-5 5' },
		pip: { d: 'M3 5h18v14H3zM12.5 11.5h6v5h-6z' },
		pipBack: { d: 'M3 5h18v14H3zM17.5 8.5l-5 5M16 13.5h-3.5V10' },
		full: { d: 'M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4' },
		exitFull: { d: 'M8 4v4H4M16 4v4h4M8 20v-4H4M16 20v-4h4' },
		back: { d: 'M14.5 5.5 8 12l6.5 6.5' },
		chevronRight: { d: 'M9.5 5.5 16 12l-6.5 6.5' },
		close: { d: 'M6 6l12 12M18 6 6 18' },
		// E1: stacked cards, for the Episodes button.
		episodes: { d: 'M5 9.2h9a2.2 2.2 0 0 1 2.2 2.2v5.9a2.2 2.2 0 0 1-2.2 2.2H5a2.2 2.2 0 0 1-2.2-2.2v-5.9A2.2 2.2 0 0 1 5 9.2zM6.4 6.2h10.4a2.4 2.4 0 0 1 2.4 2.4v7.2M10 3.2h9a2.4 2.4 0 0 1 2.4 2.4v7' },
		// The dock's Subtitles and audio (CC) and Settings (sliders) buttons, and the Settings panel's tick and note.
		subtitles: { d: 'M5.6 5.5h12.8a2.6 2.6 0 0 1 2.6 2.6v7.8a2.6 2.6 0 0 1-2.6 2.6H5.6A2.6 2.6 0 0 1 3 15.9V8.1a2.6 2.6 0 0 1 2.6-2.6zM10.3 10.2a2.3 2.3 0 1 0 0 3.6M16.8 10.2a2.3 2.3 0 1 0 0 3.6' },
		settings: { d: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0' },
		check: { d: 'M5 12.5l4.2 4.2L19 7' },
		info: { d: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 11v5M12 8h.01' },
		// The stream notices (Info tab, warning toast): a warning, and all fine.
		warn: { d: 'M12 4.2 2.8 19.5h18.4zM12 10v4.4M12 17h.01' },
		ok: { d: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M8 12.3l2.7 2.7L16 9.6' }
	} as const;
	export type PlayerIconName = keyof typeof shapes;
</script>

<script lang="ts">
	let { name, size = 24 }: { name: PlayerIconName; size?: number } = $props();
	const s = $derived(shapes[name] as { d: string; fill?: boolean; ten?: boolean });
</script>

<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill={s.fill ? 'currentColor' : 'none'} stroke={s.fill ? 'none' : 'currentColor'} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
	<path d={s.d} />
	{#if s.ten}<text x="12" y="15.2" text-anchor="middle" font-size="6.6" font-weight="700" fill="currentColor" stroke="none">10</text>{/if}
</svg>
