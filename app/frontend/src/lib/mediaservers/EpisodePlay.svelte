<script lang="ts" module>
	import { canPlay } from './player-api.ts';

	// Whether a show plays here at all, asked once per show however many episodes are shown (the server answers per show).
	const shows = new Map<number, Promise<boolean>>();
	function showPlays(titleId: number): Promise<boolean> {
		let p = shows.get(titleId);
		if (!p) {
			p = canPlay(titleId).then(
				(r) => r.playable,
				() => {
					shows.delete(titleId);
					return false;
				}
			);
			shows.set(titleId, p);
		}
		return p;
	}
</script>

<script lang="ts">
	// HolyArrsDev: ▶ on an episode's picture in a show's Library tab (step 5). Shown for an episode with a file, once the
	// show plays here (a connected media server keeps my sign-in and has it); plays that episode, asking about resuming
	// as the player always does. It sits over the picture, and shows on hover or keyboard focus (always on touch).
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { openPlayer, player } from '#lib/core/trailer/theater.svelte.ts';
	import { epCode } from './player-api.ts';

	let { titleId, title, season, episode, name = '', have }: { titleId: number; title: string; season: number; episode: number; name?: string | null; have: boolean } = $props();

	let plays = $state(false);
	$effect(() => {
		const id = titleId;
		if (!player.ready || !have) {
			plays = false;
			return;
		}
		void showPlays(id).then((ok) => {
			if (id === titleId) plays = ok;
		});
	});
	const label = $derived(name ? t('mediaservers.player.playEpisodeNamed', { ep: epCode({ season, episode }), name }) : t('mediaservers.player.playEpisode', { ep: epCode({ season, episode }) }));

	function play(e: MouseEvent) {
		e.stopPropagation();
		openPlayer(titleId, title, undefined, { season, episode });
	}
</script>

{#if plays}
	<button type="button" class="ep-play" aria-label={label} title={label} onclick={play} data-testid="episode-play"><Icon name="play" size={18} /></button>
{/if}

<style>
	/* Over the episode's picture (its box is positioned), above the row's stretched title button. */
	.ep-play { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; width: 100%; padding: 0; border: 0; background: rgb(0 0 0 / 0%); color: #fff; cursor: pointer; opacity: 0; transition: opacity var(--dur-fast) var(--ease-out), background var(--dur-fast) var(--ease-out); }
	.ep-play :global(svg) { width: 38px; height: 38px; padding: 10px; border-radius: 50%; background: rgb(16 16 20 / 62%); box-shadow: 0 2px 10px rgb(0 0 0 / 35%); }
	:global(.lib-ep:hover) .ep-play, .ep-play:focus-visible { opacity: 1; background: rgb(0 0 0 / 22%); }
	.ep-play:focus-visible { outline: none; box-shadow: inset 0 0 0 2px #fff; }
	@media (hover: none) { .ep-play { opacity: 1; } }
</style>
