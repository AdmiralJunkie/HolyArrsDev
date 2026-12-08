<script lang="ts" module>
	// The player's icons: the same shapes as the web app's player (PlayerIcon.svelte), on its 24 by 24 grid,
	// so both players look alike. Filled ones (play, pause) draw solid; the 10s carry their number.
	const shapes = {
		play: { d: 'M7.5 4.8v14.4L19.5 12z', fill: true },
		pause: { d: 'M6.5 5h3.8v14H6.5zM13.7 5h3.8v14h-3.8z', fill: true },
		back10: { d: 'M5 12a7 7 0 1 0 2.1-5M6.6 3.6v3.6h3.6', ten: true },
		forward10: { d: 'M19 12a7 7 0 1 1-2.1-5M17.4 3.6v3.6h-3.6', ten: true },
		back: { d: 'M14.5 5.5 8 12l6.5 6.5' },
		chevronRight: { d: 'M9.5 5.5 16 12l-6.5 6.5' },
		episodes: { d: 'M5 9.2h9a2.2 2.2 0 0 1 2.2 2.2v5.9a2.2 2.2 0 0 1-2.2 2.2H5a2.2 2.2 0 0 1-2.2-2.2v-5.9A2.2 2.2 0 0 1 5 9.2zM6.4 6.2h10.4a2.4 2.4 0 0 1 2.4 2.4v7.2M10 3.2h9a2.4 2.4 0 0 1 2.4 2.4v7' },
		subtitles: { d: 'M5.6 5.5h12.8a2.6 2.6 0 0 1 2.6 2.6v7.8a2.6 2.6 0 0 1-2.6 2.6H5.6A2.6 2.6 0 0 1 3 15.9V8.1a2.6 2.6 0 0 1 2.6-2.6zM10.3 10.2a2.3 2.3 0 1 0 0 3.6M16.8 10.2a2.3 2.3 0 1 0 0 3.6' },
		close: { d: 'M6 6l12 12M18 6 6 18' },
		check: { d: 'M5 12.5l4.2 4.2L19 7' },
		info: { d: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 11v5M12 8h.01' },
		settings: { d: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0' }
	} as const;
	export type IconName = keyof typeof shapes;
</script>

<script lang="ts">
	let { name, size = 38 }: { name: IconName; size?: number } = $props();
	const s = $derived(shapes[name] as { d: string; fill?: boolean; ten?: boolean });
</script>

<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill={s.fill ? 'currentColor' : 'none'} stroke={s.fill ? 'none' : 'currentColor'} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
	<path d={s.d} />
	{#if s.ten}<text x="12" y="15.2" text-anchor="middle" font-size="6.6" font-weight="700" fill="currentColor" stroke="none">10</text>{/if}
</svg>
