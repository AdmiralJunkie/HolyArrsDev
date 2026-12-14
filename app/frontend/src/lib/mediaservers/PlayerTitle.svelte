<!--
	HolyArrsDev: the player's title, top left (design U2, with U5 and U6). The title's own logo stands in for its
	name, as Fladder and the title page show it, beside a round solid back button like the dock's. A title with
	no logo shows its whole name in large type, wrapping rather than cut off (U5). On a phone the back button is a
	bare arrow and everything is smaller (U6). The episode line sits under either.
-->
<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';

	let {
		name,
		ep = '',
		logo = null,
		known = false,
		onclose,
		button = $bindable()
	}: { name: string; ep?: string; logo?: string | null; known?: boolean; onclose: () => void; button?: HTMLButtonElement } = $props();

	let failed = $state(false);
	let dark = $state(false);
	let waited = $state(false);
	// A logo that never answers must not leave the corner empty: the name shows after a short wait.
	$effect(() => {
		const id = setTimeout(() => (waited = true), 2500);
		return () => clearTimeout(id);
	});
	// A dark logo's white copy, drawn once on a canvas (a blob address, let go with the logo).
	let white = $state<string | null>(null);
	$effect(() => {
		void logo;
		failed = false;
		dark = false;
		return () => {
			if (white) URL.revokeObjectURL(white);
			white = null;
		};
	});
	const shown = $derived(logo && !failed ? logo : null);
	const showName = $derived(!shown && (known || waited || failed));

	// Dark logos vanish on a dark picture, so they turn white (as on the title page): a tiny canvas tells black from light.
	// The white copy is drawn rather than made by a CSS filter. Over an HDR video on Android a filtered layer
	// flashed as the controls came and went. Nothing here has a filter or a drop shadow for the same reason.
	function checkDark(img: HTMLImageElement) {
		if (white) return;
		try {
			const c = document.createElement('canvas');
			c.width = 48;
			c.height = 24;
			const g = c.getContext('2d', { willReadFrequently: true });
			if (!g) return;
			g.drawImage(img, 0, 0, 48, 24);
			const d = g.getImageData(0, 0, 48, 24).data;
			let lit = 0;
			let seen = 0;
			for (let i = 0; i < d.length; i += 4) {
				if (d[i + 3] < 40) continue;
				seen++;
				lit += (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
			}
			dark = seen > 20 && lit / seen < 0.22;
			if (dark) whiten(img);
		} catch {
			dark = false;
		}
	}

	function whiten(img: HTMLImageElement) {
		const w = img.naturalWidth;
		const h = img.naturalHeight;
		if (!w || !h) return;
		const c = document.createElement('canvas');
		const k = Math.min(1, 840 / w, 168 / h);
		c.width = Math.max(1, Math.round(w * k));
		c.height = Math.max(1, Math.round(h * k));
		const g = c.getContext('2d');
		if (!g) return;
		g.drawImage(img, 0, 0, c.width, c.height);
		g.globalCompositeOperation = 'source-in';
		g.fillStyle = '#fff';
		g.fillRect(0, 0, c.width, c.height);
		const from = img.src;
		c.toBlob((b) => {
			if (!b || img.src !== from || white) return;
			white = URL.createObjectURL(b);
		});
	}
</script>

<div class="ptitle" data-testid="player-title">
	<button bind:this={button} type="button" class="back" aria-label={t('mediaservers.player.close')} title={t('mediaservers.player.close')} onclick={onclose} data-testid="player-close"><Icon name="back" size={22} /></button>
	<div class="words">
		{#if shown}
			<img class="logo" class:dark src={white ?? shown} alt={name} decoding="async" onload={(e) => checkDark(e.currentTarget as HTMLImageElement)} onerror={() => (failed = true)} data-testid="player-logo" />
		{:else if showName}
			<span class="name" dir="auto" data-testid="player-name">{name}</span>
		{/if}
		{#if ep}<span class="ep" dir="auto" data-testid="player-episode">{ep}</span>{/if}
	</div>
</div>

<style>
	.ptitle { display: flex; align-items: flex-start; gap: 18px; min-width: 0; max-width: 100%; }
	/* U2: the dock's round solid button. */
	.back { pointer-events: auto; flex: none; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border-radius: 50%; border: 1px solid rgb(255 255 255 / 12%); background: rgb(18 18 26 / 74%); color: #fff; cursor: pointer; }
	.back:hover { background: rgb(40 40 52 / 70%); }
	.back:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.words { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; min-width: 0; padding-top: 2px; }
	/* The logo keeps its own shape within a box: wide ones by width, tall ones by height. */
	.logo { display: block; width: auto; height: auto; max-width: min(420px, 38vw); max-height: clamp(44px, 9vh, 84px); object-fit: contain; object-position: left center; }
	/* U5: no logo: the whole name, large, wrapping onto more lines rather than cut off. */
	.name { max-width: min(620px, 60vw); font: 700 clamp(22px, 2.6vw, 34px) / 1.12 var(--font-ui); letter-spacing: -0.01em; text-shadow: 0 1px 3px rgb(0 0 0 / 75%); overflow-wrap: anywhere; }
	.ep { max-width: min(620px, 60vw); font: 500 15px/1.3 var(--font-ui); color: rgb(255 255 255 / 86%); text-shadow: 0 1px 3px rgb(0 0 0 / 75%); }
	/* U6: phones (upright, or sideways and short): a bare arrow (the top shade behind it keeps it clear), and everything smaller. */
	@media (max-width: 640px), (max-height: 500px) {
		.ptitle { gap: 4px; }
		.back { border: 0; background: transparent; }
		.back:hover { background: rgb(255 255 255 / 14%); }
		.words { gap: 6px; padding-top: 7px; }
		.logo { max-width: min(260px, 52vw); max-height: 40px; }
		.name { max-width: 70vw; font-size: 20px; }
		.ep { max-width: 70vw; font-size: 12px; }
	}
</style>
