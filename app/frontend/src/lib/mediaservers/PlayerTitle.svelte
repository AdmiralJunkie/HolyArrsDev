<!--
	HolyArrsDev: the player's title, top left (design U2, with U5 and U6). The title's own logo stands in for its
	name, as Fladder and the title page show it, beside a round frosted back button like the dock's. A title with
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
	$effect(() => {
		void logo;
		failed = false;
		dark = false;
	});
	const shown = $derived(logo && !failed ? logo : null);
	const showName = $derived(!shown && (known || waited || failed));

	// Dark logos vanish on a dark picture, so they turn white (as on the title page): a tiny canvas tells black from light.
	function checkDark(img: HTMLImageElement) {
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
		} catch {
			dark = false;
		}
	}
</script>

<div class="ptitle" data-testid="player-title">
	<button bind:this={button} type="button" class="back" aria-label={t('mediaservers.player.close')} title={t('mediaservers.player.close')} onclick={onclose} data-testid="player-close"><Icon name="back" size={22} /></button>
	<div class="words">
		{#if shown}
			<img class="logo" class:dark src={shown} alt={name} decoding="async" onload={(e) => checkDark(e.currentTarget as HTMLImageElement)} onerror={() => (failed = true)} data-testid="player-logo" />
		{:else if showName}
			<span class="name" dir="auto" data-testid="player-name">{name}</span>
		{/if}
		{#if ep}<span class="ep" dir="auto" data-testid="player-episode">{ep}</span>{/if}
	</div>
</div>

<style>
	.ptitle { display: flex; align-items: flex-start; gap: 18px; min-width: 0; max-width: 100%; }
	/* U2: the dock's round frosted button. */
	.back { pointer-events: auto; flex: none; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border-radius: 50%; border: 1px solid rgb(255 255 255 / 12%); background: rgb(18 18 26 / 58%); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); color: #fff; cursor: pointer; }
	.back:hover { background: rgb(40 40 52 / 70%); }
	.back:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.words { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; min-width: 0; padding-top: 2px; }
	/* The logo keeps its own shape within a box: wide ones by width, tall ones by height. */
	.logo { display: block; width: auto; height: auto; max-width: min(420px, 38vw); max-height: clamp(44px, 9vh, 84px); object-fit: contain; object-position: left center; filter: drop-shadow(0 2px 12px rgb(0 0 0 / 50%)); }
	.logo.dark { filter: brightness(0) invert(1) drop-shadow(0 2px 12px rgb(0 0 0 / 50%)); }
	/* U5: no logo: the whole name, large, wrapping onto more lines rather than cut off. */
	.name { max-width: min(620px, 60vw); font: 700 clamp(22px, 2.6vw, 34px) / 1.12 var(--font-ui); letter-spacing: -0.01em; text-shadow: 0 1px 3px rgb(0 0 0 / 75%); overflow-wrap: anywhere; }
	.ep { max-width: min(620px, 60vw); font: 500 15px/1.3 var(--font-ui); color: rgb(255 255 255 / 86%); text-shadow: 0 1px 3px rgb(0 0 0 / 75%); }
	/* U6: phones (upright, or sideways and short): a bare arrow with a shadow, and everything smaller. */
	@media (max-width: 640px), (max-height: 500px) {
		.ptitle { gap: 4px; }
		.back { border: 0; background: transparent; backdrop-filter: none; -webkit-backdrop-filter: none; filter: drop-shadow(0 1px 3px rgb(0 0 0 / 70%)); }
		.back:hover { background: rgb(255 255 255 / 14%); }
		.words { gap: 6px; padding-top: 7px; }
		.logo { max-width: min(260px, 52vw); max-height: 40px; }
		.name { max-width: 70vw; font-size: 20px; }
		.ep { max-width: 70vw; font-size: 12px; }
	}
</style>
