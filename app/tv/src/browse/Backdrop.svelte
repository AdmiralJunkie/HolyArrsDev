<script lang="ts">
	// The focused title's art across the whole screen, with a light shade on the
	// left and along the bottom so the words and rows stay readable. In two
	// steps: a quick 780 px copy once focus rests, then the sharp 1920 px copy
	// if focus stays. A title seen lately is kept decoded and shows sharp at once.
	import { onDestroy } from 'svelte';
	import { artOf, load, ready } from '../lib/artcache.ts';

	// wait: how long focus must rest before the picture changes (0 when a tab changes, so page and art arrive together).
	let { src, dim = 0, wait = 150 }: { src: string | null; dim?: number; wait?: number } = $props();

	const SHARP_AFTER_MS = 500;
	type Layer = { id: number; src: string; on: boolean };
	let layers = $state<Layer[]>([]);
	let next = 0;
	let timers: ReturnType<typeof setTimeout>[] = [];
	let wanted: string | null = null;

	$effect(() => {
		const want = src;
		if (want === wanted) return;
		wanted = want;
		for (const t of timers) clearTimeout(t);
		timers = [];
		const art = artOf(want);
		if (!art) {
			layers = [];
			return;
		}
		const first = layers.length ? wait : 0;
		if (ready(art.sharp)) {
			later(() => void show(want, art.sharp), first);
			return;
		}
		later(() => void show(want, art.quick), first);
		if (art.sharp !== art.quick) later(() => void show(want, art.sharp), first + SHARP_AFTER_MS);
	});

	function later(f: () => void, ms: number) {
		if (ms <= 0) f();
		else timers.push(setTimeout(f, ms));
	}

	async function show(want: string | null, pic: string) {
		try {
			await load(pic);
		} catch {
			return; // a picture that fails to load keeps the last one
		}
		if (want !== wanted) return;
		const top = layers[layers.length - 1];
		if (top && top.src === pic) return;
		const layer: Layer = { id: ++next, src: pic, on: false };
		layers = [...layers.slice(-1), layer];
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				layers = layers.map((l) => (l.id === layer.id ? { ...l, on: true } : l));
			})
		);
	}

	function faded(id: number) {
		// once the new picture is in, drop the ones under it
		const at = layers.findIndex((l) => l.id === id);
		if (at > 0 && layers[at].on) layers = layers.slice(at);
	}

	onDestroy(() => {
		for (const t of timers) clearTimeout(t);
	});
</script>

{#each layers as l (l.id)}
	<img class="art" class:on={l.on} src={l.src} alt="" ontransitionend={() => faded(l.id)} />
{/each}
<div class="shade left"></div>
<div class="shade bottom"></div>
<div class="shade top"></div>
<div class="dim" style="opacity: {dim}"></div>

<style>
	.art {
		position: absolute;
		top: 0;
		left: 0;
		width: 1920px;
		height: 1080px;
		object-fit: cover;
		opacity: 0;
		transition: opacity 0.3s ease;
	}
	.art.on {
		opacity: 1;
	}
	.shade,
	.dim {
		position: absolute;
		top: 0;
		left: 0;
		width: 1920px;
		height: 1080px;
		pointer-events: none;
	}
	.left {
		background: linear-gradient(90deg, rgba(11, 11, 16, 0.82) 0%, rgba(11, 11, 16, 0.5) 30%, rgba(11, 11, 16, 0) 58%);
	}
	.bottom {
		background: linear-gradient(0deg, rgba(11, 11, 16, 0.9) 0%, rgba(11, 11, 16, 0.55) 28%, rgba(11, 11, 16, 0) 52%);
	}
	.top {
		height: 170px;
		background: linear-gradient(180deg, rgba(11, 11, 16, 0.65), rgba(11, 11, 16, 0));
	}
	.dim {
		background: #0b0b10;
		transition: opacity 0.3s ease;
	}
</style>
