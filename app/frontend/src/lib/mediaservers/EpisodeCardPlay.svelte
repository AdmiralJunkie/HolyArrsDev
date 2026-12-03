<!-- HolyArrsDev: an Overview episode card's play overlay (title page, Seasons). Shown on the picture of an episode that has
a file in the Library, once the show plays here: the whole picture plays that episode, with the trailer cards' small ▶
at the bottom left and, at the top right, the logo of the media server it plays from (Jellyfin now; Plex or Emby once
they play). Episodes without a file stay plain metadata cards. -->
<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { LinkLogo } from '#lib/accounts/index.ts';
	import { openPlayer, player } from '#lib/core/trailer/theater.svelte.ts';
	import { epCode } from './player-api.ts';
	import { filedEpisodes, showServerKind } from './episode-play.ts';

	let { titleId, title, season, episode, name = '' }: { titleId: number; title: string; season: number; episode: number; name?: string } = $props();

	let kind = $state('');
	$effect(() => {
		const id = titleId,
			s = season,
			n = episode;
		kind = '';
		if (!player.ready) return;
		let live = true;
		void Promise.all([showServerKind(id), filedEpisodes(id, s)]).then(([k, have]) => {
			if (live) kind = have.has(n) ? k : '';
		});
		return () => (live = false);
	});

	const serverWord = (k: string) => (k === 'jellyfin' ? 'Jellyfin' : k === 'plex' ? 'Plex' : k === 'emby' ? 'Emby' : k);
	const label = $derived(name ? t('mediaservers.player.playEpisodeNamed', { ep: epCode({ season, episode }), name }) : t('mediaservers.player.playEpisode', { ep: epCode({ season, episode }) }));
</script>

{#if kind}
	<button type="button" class="ecp" aria-label={t('mediaservers.player.playEpFromServer', { ep: label, server: serverWord(kind) })} title={label} onclick={() => openPlayer(titleId, title, undefined, { season, episode })} data-testid="episode-card-play">
		<span class="logo" aria-hidden="true"><LinkLogo {kind} size={14} label="" /></span>
		<span class="glyph" aria-hidden="true"><Icon name="play" size={14} /></span>
	</button>
{/if}

<style>
	/* Over the card's picture (its box is positioned): the trailer cards' ▶ and hover. */
	.ecp { position: absolute; inset: 0; z-index: 1; display: block; width: 100%; padding: 0; border: 0; border-radius: inherit; background: none; cursor: pointer; }
	.glyph { position: absolute; left: 8px; bottom: 8px; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: rgb(0 0 0 / 45%); border: 1px solid rgb(255 255 255 / 35%); color: #fff; backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); transition: transform var(--dur) var(--ease-spring), background var(--dur-fast) var(--ease-out); }
	.logo { position: absolute; right: 8px; top: 8px; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: rgb(0 0 0 / 45%); border: 1px solid rgb(255 255 255 / 22%); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
	.ecp:hover .glyph { transform: scale(1.1); background: rgb(0 0 0 / 60%); }
	:global(.still:has(> .ecp:hover) img) { transform: scale(1.04); }
	:global(.still:has(> .ecp) img) { transition: transform var(--dur-slow) var(--ease-out); }
	.ecp:focus-visible { outline: none; box-shadow: inset 0 0 0 2px #fff; }
	@media (prefers-reduced-motion: reduce) { .glyph { transition: none; } :global(.still:has(> .ecp) img) { transition: none; } }
</style>
