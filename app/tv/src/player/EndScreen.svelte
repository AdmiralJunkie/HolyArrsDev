<script lang="ts">
	// The end of an episode or a movie, in the web app's layout (designs O1 with the Q5/Q6 tag, and O3). The finished
	// video keeps playing full size behind a dark gradient: it is never moved or resized (webOS draws the video on
	// its own layer, which the page can't move, and on Android a resize can freeze the picture). A card on the right
	// says what comes next: a heading, a picture with the countdown ring, a name, a tag saying whether it is in my
	// Library, a line about it, and the buttons (the first one, or the one marked data-nav-first, has focus). Bottom
	// left: what just ended and, while its credits still roll, Watch the credits.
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
		tag = null,
		count,
		total,
		ringWords = 'sec',
		early,
		oncredits,
		buttons
	}: {
		was: string;
		heading: string;
		pic: string | null;
		name: string;
		meta?: string;
		/** A tag under the name: in my Library (green) or not. */
		tag?: { text: string; inLibrary: boolean } | null;
		count: number;
		total: number;
		ringWords?: string;
		early: boolean;
		oncredits: () => void;
		buttons: Snippet;
	} = $props();

	let bad = $state(false);
	let box: HTMLElement;
	$effect(() => {
		requestAnimationFrame(() => focusFirst(box.querySelector('.buttons') || box));
	});
</script>

<div class="end" data-nav-modal bind:this={box} role="group" aria-label={heading}>
	<div class="next">
		<small>{heading}</small>
		<div class="still">
			{#if pic && !bad}<img src={pic} alt="" onerror={() => (bad = true)} />{/if}
			<Ring {count} {total} words={ringWords} />
		</div>
		<b>{name}</b>
		{#if tag || meta}
			<p class="meta">
				{#if tag}<span class="tag" class:in={tag.inLibrary}>{tag.text}</span>{/if}{#if meta}<span class="words">{meta}</span>{/if}
			</p>
		{/if}
		<div class="buttons">{@render buttons()}</div>
	</div>
	<div class="was">
		<span class="was-name">{was}</span>
		{#if early}<button type="button" class="ghost big" data-nav onclick={oncredits}><Icon name="back" size={29} />Watch the credits</button>{/if}
	</div>
</div>

<style>
	/* The video stays as it is underneath; the gradient darkens the right side for the card. */
	.end {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		z-index: 1;
		color: #ffffff;
		background: linear-gradient(90deg, rgb(8 9 14 / 0%) 34%, rgb(8 9 14 / 72%) 54%, rgb(8 9 14 / 94%) 72%);
		animation: in 0.35s ease both;
	}
	@keyframes in {
		from {
			opacity: 0;
		}
	}
	@keyframes slide {
		from {
			opacity: 0;
			transform: translateX(51px);
		}
	}
	.next {
		position: absolute;
		right: 90px;
		top: 77px;
		bottom: 77px;
		width: 845px;
		display: flex;
		flex-direction: column;
		justify-content: center;
		animation: slide 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	.next > * {
		margin-bottom: 22px;
	}
	.next > *:last-child {
		margin-bottom: 0;
	}
	.was {
		position: absolute;
		left: 77px;
		bottom: 70px;
		max-width: 768px;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
	}
	.was-name {
		font-size: 22px;
		line-height: 1.4;
		opacity: 0.8;
		text-shadow: 0 2px 10px rgb(0 0 0 / 60%);
	}
	.was button {
		margin-top: 16px;
	}
	small {
		font-size: 21px;
		font-weight: 500;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		opacity: 0.78;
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
		box-shadow: 0 19px 64px rgb(0 0 0 / 55%);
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
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		font-size: 22px;
		line-height: 1.5;
	}
	.words {
		opacity: 0.78;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.tag {
		display: inline-flex;
		align-items: center;
		height: 38px;
		margin: 0 16px 6px 0;
		padding: 0 16px;
		border-radius: 19px;
		background: rgb(255 255 255 / 14%);
		color: #e4e4e8;
		font-size: 19px;
		font-weight: 600;
		white-space: nowrap;
	}
	.tag.in {
		background: rgb(95 211 141 / 18%);
		color: #9be8b9;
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
