<script lang="ts">
	// The end of an episode or a movie, in the web app's layout (designs G2b and N1, N3 to N6). The finished video
	// shrinks to a window top left (Player.svelte moves it; this screen leaves its place), named under it, with
	// Watch the credits while they still roll. The rest is what comes next: a heading, a picture with the
	// countdown ring, a name, a line about it, an optional chip, and the buttons (the first one has focus).
	import type { Snippet } from 'svelte';
	import { focusFirst } from '../lib/remote.ts';
	import Icon from './Icon.svelte';
	import Ring from './Ring.svelte';

	let {
		was,
		heading,
		pic,
		name,
		meta = '',
		chip = '',
		count,
		total,
		ringWords = 'sec',
		early,
		windowW,
		windowH,
		oncredits,
		buttons
	}: {
		was: string;
		heading: string;
		pic: string | null;
		name: string;
		meta?: string;
		chip?: string;
		count: number;
		total: number;
		ringWords?: string;
		early: boolean;
		windowW: number;
		windowH: number;
		oncredits: () => void;
		buttons: Snippet;
	} = $props();

	let bad = $state(false);
	let box: HTMLElement;
	$effect(() => {
		requestAnimationFrame(() => focusFirst(box.querySelector('.buttons') || box));
	});
</script>

<div class="end" data-nav-modal bind:this={box} style="padding-left: {77 + windowW + 90}px" role="group" aria-label={heading}>
	<div class="was" style="top: {77 + windowH + 22}px; width: {windowW}px">
		<span class="was-name">{was}</span>
		{#if early}<button type="button" class="ghost" data-nav onclick={oncredits}><Icon name="back" size={26} />Watch the credits</button>{/if}
	</div>
	<div class="next">
		<small>{heading}</small>
		<div class="still">
			{#if pic && !bad}<img src={pic} alt="" onerror={() => (bad = true)} />{/if}
			<Ring {count} {total} words={ringWords} />
		</div>
		<b>{name}</b>
		{#if meta}<p class="meta">{meta}</p>{/if}
		{#if chip}<span class="chip">{chip}</span>{/if}
		<div class="buttons">{@render buttons()}</div>
	</div>
</div>

<style>
	.end {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		z-index: 1;
		display: flex;
		align-items: center;
		padding: 77px 77px 77px 77px;
		box-sizing: border-box;
		background: radial-gradient(120% 90% at 75% 40%, #2a1f2e, #0b0c12 70%);
		color: #ffffff;
		animation: in 0.35s ease both;
	}
	@keyframes in {
		from {
			opacity: 0;
		}
	}
	.was {
		position: absolute;
		left: 77px;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
	}
	.was-name {
		font-size: 22px;
		line-height: 1.4;
		opacity: 0.75;
		margin-bottom: 16px;
	}
	.next {
		flex: 1;
		min-width: 0;
		max-width: 1216px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
	}
	.next > * {
		margin-bottom: 22px;
	}
	.next > *:last-child {
		margin-bottom: 0;
	}
	small {
		font-size: 21px;
		font-weight: 500;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		opacity: 0.75;
	}
	/* 16 by 9 without aspect-ratio (Chromium 79): the height comes from the padding. */
	.still {
		position: relative;
		width: 100%;
		height: 0;
		padding-top: 56.25%;
		border-radius: 26px;
		overflow: hidden;
		background: rgb(255 255 255 / 6%);
	}
	.still img {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	b {
		font-size: 48px;
		font-weight: 700;
		line-height: 1.2;
	}
	.meta {
		margin-top: 0;
		font-size: 22px;
		line-height: 1.5;
		opacity: 0.75;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.chip {
		display: inline-flex;
		align-self: flex-start;
		align-items: center;
		height: 42px;
		padding: 0 16px;
		border-radius: 21px;
		background: rgb(255 255 255 / 12%);
		font-size: 19px;
		font-weight: 500;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
	}
	.buttons :global(button) {
		margin-right: 16px;
	}
	/* The buttons the end screens pass in. */
	.end :global(.play) {
		display: inline-flex;
		align-items: center;
		height: 70px;
		padding: 0 32px 0 22px;
		border-radius: 35px;
		background: #ffffff;
		color: #111111;
		font-size: 24px;
		font-weight: 600;
		transition: transform 0.15s ease;
	}
	.end :global(.play.text) {
		padding: 0 32px;
	}
	.end :global(.play.go) {
		padding: 0 22px 0 32px;
	}
	.end :global(.ghost) {
		display: inline-flex;
		align-items: center;
		height: 54px;
		padding: 0 22px 0 16px;
		border: 2px solid rgb(255 255 255 / 22%);
		border-radius: 27px;
		background: rgb(255 255 255 / 10%);
		color: #ffffff;
		font-size: 21px;
		font-weight: 500;
		transition: transform 0.15s ease;
	}
	.end :global(.ghost.big) {
		height: 70px;
		padding: 0 26px 0 16px;
		border-radius: 35px;
		font-size: 24px;
	}
	.end :global(.ghost.plain) {
		padding: 0 26px;
	}
	.end :global(.ghost.round) {
		width: 70px;
		padding: 0;
		justify-content: center;
	}
	.end :global(.ghost.round svg) {
		margin: 0;
	}
	.end :global(.play svg),
	.end :global(.ghost svg) {
		margin-right: 8px;
	}
	.end :global(.play.go svg) {
		margin: 0 0 0 6px;
	}
	.end :global(.play:focus) {
		box-shadow:
			0 0 0 4px #0b0c12,
			0 0 0 8px #ffffff;
		transform: scale(1.06);
	}
	.end :global(.ghost:focus) {
		background: rgb(255 255 255 / 26%);
		box-shadow: 0 0 0 4px #ffffff;
		transform: scale(1.06);
	}
</style>
