<script lang="ts">
	// One row of posters on the home screen. A long row (every movie A to Z)
	// draws only the posters near the focused one, so the TV keeps up; the row
	// slides so the focused poster stays near the left.
	import { posterUrl, type Row, type Title } from '../lib/library.ts';
	import { focus } from '../lib/remote.ts';

	let {
		row,
		at = $bindable(0),
		onfocus,
		onopen
	}: { row: Row; at?: number; onfocus: (t: Title) => void; onopen: (t: Title) => void } = $props();

	const W = 220;
	const STEP = 248;
	const BEFORE = 6;
	const AFTER = 9;

	const from = $derived(Math.max(0, at - BEFORE));
	const to = $derived(Math.min(row.titles.length, at + AFTER));
	const shownTitles = $derived(row.titles.slice(from, to));
	const shift = $derived(Math.max(0, at - 1) * STEP);

	let strip: HTMLElement;

	/** Focuses this row's poster at index i (the home screen restoring where I was). */
	export function focusAt(i: number): void {
		at = Math.max(0, Math.min(row.titles.length - 1, i));
		requestAnimationFrame(() => strip && focus(strip.querySelector<HTMLElement>(`[data-index="${at}"]`)));
	}

	function focused(i: number) {
		at = i;
		onfocus(row.titles[i]);
	}
</script>

<section class="row">
	<h2>{row.name}</h2>
	<div class="window">
		<div class="strip" bind:this={strip} style="transform: translateX({-shift}px); width: {row.titles.length * STEP}px">
			{#each shownTitles as t, k (t.id)}
				{@const i = from + k}
				{@const src = posterUrl(t.poster)}
				<button
					class="poster"
					data-nav
					data-nav-group={row.id}
					data-index={i}
					style="left: {i * STEP}px; width: {W}px"
					onfocus={() => focused(i)}
					onclick={() => onopen(t)}
					aria-label={t.name}
				>
					{#if src}
						<img {src} alt="" loading="lazy" />
					{:else}
						<span class="name">{t.name}</span>
					{/if}
				</button>
			{/each}
		</div>
	</div>
</section>

<style>
	.row {
		height: 440px;
	}
	h2 {
		margin: 0 0 4px 96px;
		font-size: 32px;
		font-weight: 600;
	}
	.window {
		position: relative;
		height: 384px;
		overflow: hidden;
		padding-left: 96px;
	}
	.strip {
		position: relative;
		height: 384px;
		transition: transform 0.22s ease;
		will-change: transform;
	}
	.poster {
		position: absolute;
		top: 26px;
		height: 330px;
		border-radius: 14px;
		overflow: hidden;
		background: #1c1c26;
		transition: transform 0.15s ease;
	}
	/* The focus ring is drawn once and only faded in: an animated box-shadow
	   makes the TV repaint the poster on every frame. */
	.poster::after {
		content: '';
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		border-radius: 14px;
		box-shadow:
			inset 0 0 0 5px #ffffff,
			inset 0 0 0 9px #0b0b10;
		opacity: 0;
		transition: opacity 0.12s ease;
		pointer-events: none;
	}
	.poster:focus::after {
		opacity: 1;
	}
	.poster img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.poster .name {
		display: block;
		padding: 24px 18px;
		font-size: 26px;
		text-align: left;
	}
	.poster:focus {
		transform: scale(1.06);
		z-index: 2;
	}
</style>
