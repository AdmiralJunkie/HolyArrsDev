<script lang="ts">
	// The Next card (the web app's design B) while a show's episode plays: the next episode's still,
	// "Next · S1 E4", its name and a white Play next pill, bottom right above the dock. It fades with the controls.
	import { epCode } from '../lib/format.ts';
	import type { Episode } from '../lib/playback.ts';
	import { sized, type EpisodeArt } from './art.ts';
	import Icon from './Icon.svelte';

	let { ep, art, fallback, faded = false, onplay }: { ep: Episode; art: EpisodeArt; fallback: string | null; faded?: boolean; onplay: () => void } = $props();

	const pic = $derived(sized(art.still || fallback, 300));
	let bad = $state(false);
</script>

<div class="card" class:faded role="group" aria-label="Next episode: {epCode(ep)} {ep.name}">
	<span class="thumb">{#if pic && !bad}<img src={pic} alt="" onerror={() => (bad = true)} />{/if}</span>
	<span class="words">
		<small>Next · {epCode(ep)}</small>
		{#if ep.name}<b>{ep.name}</b>{/if}
		<button type="button" class="play" data-dock="next" onclick={onplay}><Icon name="play" size={26} />Play next</button>
	</span>
</div>

<style>
	.card {
		position: absolute;
		right: 38px;
		bottom: 179px;
		width: 512px;
		box-sizing: border-box;
		display: flex;
		align-items: center;
		padding: 16px;
		border-radius: 26px;
		background: rgb(18 18 26 / 58%);
		-webkit-backdrop-filter: blur(29px);
		backdrop-filter: blur(29px);
		border: 2px solid rgb(255 255 255 / 12%);
		color: #ffffff;
		transition: opacity 0.25s;
	}
	.faded {
		opacity: 0;
	}
	.thumb {
		flex: none;
		width: 180px;
		height: 101px;
		margin-right: 19px;
		border-radius: 14px;
		overflow: hidden;
		background: rgb(255 255 255 / 8%);
	}
	.thumb img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.words {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		min-width: 0;
	}
	small {
		font-size: 18px;
		font-weight: 500;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		opacity: 0.72;
	}
	b {
		max-width: 100%;
		margin-top: 5px;
		font-size: 22px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.play {
		display: inline-flex;
		align-items: center;
		height: 51px;
		margin-top: 11px;
		padding: 0 19px 0 13px;
		border-radius: 26px;
		background: #ffffff;
		color: #111111;
		font-size: 21px;
		font-weight: 600;
		transition: transform 0.15s ease;
	}
	.play :global(svg) {
		margin-right: 6px;
	}
	.play:focus {
		box-shadow:
			0 0 0 4px rgb(18 18 26 / 90%),
			0 0 0 8px #ffffff;
		transform: scale(1.06);
	}
</style>
