<script lang="ts">
	// The player's title, top left: the browser player's design U2 at TV size.
	// The title's own logo stands in for its name beside a round back button
	// like the dock's; with no logo the whole name shows in large type,
	// wrapping rather than cut off (U5). The episode line sits under either.
	// No backdrop blur: webOS draws the video on its own layer, and a blur over
	// it shows as a black box.
	import Icon from './Icon.svelte';

	let { name, ep = '', logo = null, known = false, onclose }: { name: string; ep?: string; logo?: string | null; known?: boolean; onclose: () => void } = $props();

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
			const g = c.getContext('2d');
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

<div class="ptitle">
	<!-- Up from the progress bar (or the Next card) reaches it; OK leaves the player. -->
	<button type="button" class="back" data-dock="back" aria-label="Back" onclick={onclose}><Icon name="back" size={35} /></button>
	<div class="words">
		{#if shown}
			<img class="logo" class:dark src={shown} alt={name} onload={(e) => checkDark(e.currentTarget as HTMLImageElement)} onerror={() => (failed = true)} />
		{:else if showName}
			<span class="name">{name}</span>
		{/if}
		{#if ep}<span class="ep">{ep}</span>{/if}
	</div>
</div>

<style>
	.ptitle {
		display: flex;
		align-items: flex-start;
		min-width: 0;
		max-width: 100%;
	}
	/* U2: the dock's round button (solid, see above). */
	.back {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 70px;
		height: 70px;
		margin-right: 29px;
		border-radius: 50%;
		border: 2px solid rgb(255 255 255 / 12%);
		background: rgb(18 18 26 / 74%);
		color: #ffffff;
		transition: transform 0.15s ease;
	}
	.back:focus {
		background: #ffffff;
		color: #111111;
		box-shadow: 0 0 0 4px #ffffff;
		transform: scale(1.08);
	}
	.words {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
		padding-top: 3px;
	}
	/* The logo keeps its own shape within a box: wide ones by width, tall ones by height. */
	.logo {
		display: block;
		width: auto;
		height: auto;
		max-width: 672px;
		max-height: 134px;
		margin-bottom: 16px;
		object-fit: contain;
		object-position: left center;
		filter: drop-shadow(0 3px 19px rgb(0 0 0 / 50%));
	}
	.logo.dark {
		filter: brightness(0) invert(1) drop-shadow(0 3px 19px rgb(0 0 0 / 50%));
	}
	/* U5: no logo: the whole name, large, wrapping onto more lines rather than cut off. */
	.name {
		max-width: 992px;
		margin-bottom: 16px;
		font-size: 54px;
		font-weight: 700;
		line-height: 1.12;
		letter-spacing: -0.01em;
		text-shadow: 0 2px 5px rgb(0 0 0 / 75%);
		overflow-wrap: break-word;
	}
	.ep {
		max-width: 992px;
		font-size: 24px;
		font-weight: 500;
		line-height: 1.3;
		color: rgb(255 255 255 / 86%);
		text-shadow: 0 2px 5px rgb(0 0 0 / 75%);
	}
</style>
