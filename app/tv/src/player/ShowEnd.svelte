<script lang="ts">
	// The end of a show (the web app's design G4): its last episode is over, so a card bottom right says I've
	// finished it, counts down to closing the player, and offers Back to the show and, while the credits still
	// roll, Watch the credits.
	import { focusFirst } from '../lib/remote.ts';
	import Icon from './Icon.svelte';

	let { show, count, early, onback, oncredits }: { show: string; count: number; early: boolean; onback: () => void; oncredits: () => void } = $props();
	let box: HTMLElement;
	$effect(() => {
		requestAnimationFrame(() => focusFirst(box));
	});
</script>

<div class="show-end" data-nav-modal bind:this={box} role="group" aria-label="Last episode">
	<small>Last episode</small>
	<b>You’ve finished {show}</b>
	<span class="count">Closing in {count}</span>
	<div class="buttons">
		<button type="button" class="back" data-nav data-nav-first onclick={onback}>Back to the show</button>
		{#if early}<button type="button" class="ghost" data-nav onclick={oncredits}><Icon name="back" size={26} />Watch the credits</button>{/if}
	</div>
</div>

<style>
	.show-end {
		position: absolute;
		right: 38px;
		bottom: 179px;
		z-index: 1;
		width: 576px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		padding: 26px;
		border-radius: 29px;
		background: rgb(18 18 26 / 58%);
		-webkit-backdrop-filter: blur(29px);
		backdrop-filter: blur(29px);
		border: 2px solid rgb(255 255 255 / 12%);
		color: #ffffff;
	}
	.show-end > * {
		margin-bottom: 16px;
	}
	.show-end > *:last-child {
		margin-bottom: 0;
	}
	small {
		font-size: 19px;
		font-weight: 500;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		opacity: 0.75;
	}
	b {
		font-size: 27px;
		font-weight: 600;
		line-height: 1.3;
	}
	.count {
		font-size: 21px;
		opacity: 0.72;
		font-variant-numeric: tabular-nums;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
	}
	button {
		height: 54px;
		margin-right: 13px;
		border-radius: 27px;
		font-size: 21px;
		transition: transform 0.15s ease;
	}
	.back {
		padding: 0 22px;
		background: #ffffff;
		color: #111111;
		font-weight: 600;
	}
	.ghost {
		display: inline-flex;
		align-items: center;
		padding: 0 22px 0 16px;
		border: 2px solid rgb(255 255 255 / 22%);
		background: rgb(255 255 255 / 10%);
		color: #ffffff;
		font-weight: 500;
	}
	.ghost :global(svg) {
		margin-right: 8px;
	}
	.back:focus {
		box-shadow:
			0 0 0 4px rgb(18 18 26 / 90%),
			0 0 0 8px #ffffff;
		transform: scale(1.06);
	}
	.ghost:focus {
		background: rgb(255 255 255 / 26%);
		box-shadow: 0 0 0 4px #ffffff;
		transform: scale(1.06);
	}
</style>
