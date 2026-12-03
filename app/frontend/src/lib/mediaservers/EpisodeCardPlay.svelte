<!-- HolyArrsDev: an Overview episode card's play overlay (title page, Seasons), the design the user picked ("D · Info
bar"). Shown on the picture of an episode the media server Play uses has, once the show plays here: the whole picture
plays it, and a dark band along the bottom holds ▶ with Play, "Resume · N min left" or "Watched · Play again", and the
server's logo on the right (Jellyfin now; Plex or Emby once they play). A partly watched episode has a red progress
line along the bottom edge with a rounded end; a watched one a "✓ Watched" tag at the top left. Episodes the server
doesn't have stay plain metadata cards. -->
<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import { LinkLogo } from '#lib/accounts/index.ts';
	import { openPlayer, player } from '#lib/core/trailer/theater.svelte.ts';
	import { epCode, TICKS, type Episode } from './player-api.ts';
	import { showEpisodes } from './episode-play.ts';

	let { titleId, title, season, episode, name = '' }: { titleId: number; title: string; season: number; episode: number; name?: string } = $props();

	let kind = $state('');
	let ep = $state<Episode | null>(null);
	$effect(() => {
		const id = titleId,
			key = `${season}:${episode}`;
		kind = '';
		ep = null;
		// Not while the player is open; asked again once it closes (resume points and watched marks move on).
		if (!player.ready || player.open) return;
		let live = true;
		void showEpisodes(id).then((s) => {
			if (!live) return;
			ep = s?.episodes.get(key) ?? null;
			kind = ep ? (s?.kind ?? '') : '';
		});
		return () => (live = false);
	});

	// Part way through: not watched, a resume point, and something left.
	const part = $derived(!!ep && !ep.played && ep.resume_ticks > 0 && ep.runtime_ticks > ep.resume_ticks);
	const left = $derived(part && ep ? Math.max(1, Math.round((ep.runtime_ticks - ep.resume_ticks) / TICKS / 60)) : 0);
	const done = $derived(part && ep ? Math.min(100, Math.max(2, (ep.resume_ticks / ep.runtime_ticks) * 100)) : 0);
	const words = $derived(ep?.played ? t('mediaservers.player.cardWatched') : part ? t('mediaservers.player.cardResume', { n: left }) : t('mediaservers.player.cardPlay'));
	const serverWord = (k: string) => (k === 'jellyfin' ? 'Jellyfin' : k === 'plex' ? 'Plex' : k === 'emby' ? 'Emby' : k);
	const label = $derived(
		t('mediaservers.player.playEpFromServer', {
			ep: name ? t('mediaservers.player.playEpisodeNamed', { ep: epCode({ season, episode }), name }) : t('mediaservers.player.playEpisode', { ep: epCode({ season, episode }) }),
			server: serverWord(kind)
		})
	);
</script>

{#if kind && ep}
	<button type="button" class="ecp" aria-label={`${label}. ${words}`} title={label} onclick={() => openPlayer(titleId, title, undefined, { season, episode })} data-testid="episode-card-play" data-state={ep.played ? 'watched' : part ? 'part' : 'new'}>
		{#if ep.played}<span class="watched"><svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#5fd38d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>{t('mediaservers.player.watchedTag')}</span>{/if}
		<span class="band" aria-hidden="true"></span>
		<span class="act" aria-hidden="true"><span class="glyph"><Icon name="play" size={12} /></span>{words}</span>
		<span class="logo" aria-hidden="true"><LinkLogo {kind} size={15} label="" /></span>
		{#if part}<span class="bar" aria-hidden="true"><span style:width={`${done}%`}></span></span>{/if}
	</button>
{/if}

<style>
	/* Over the card's picture (its box is positioned and clips to its rounded corners). */
	.ecp { position: absolute; inset: 0; z-index: 1; display: block; width: 100%; padding: 0; border: 0; border-radius: inherit; background: none; color: #fff; cursor: pointer; font: 600 12.5px/1 var(--font-ui); text-align: left; }
	.band { position: absolute; left: 0; right: 0; bottom: 0; height: 64px; background: linear-gradient(to top, rgb(0 0 0 / 78%), rgb(0 0 0 / 0%)); }
	.act { position: absolute; left: 10px; bottom: 10px; display: flex; align-items: center; gap: 8px; max-width: calc(100% - 52px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 2px rgb(0 0 0 / 50%); }
	.glyph { flex: none; display: flex; align-items: center; justify-content: center; width: 26px; height: 26px; box-sizing: border-box; border-radius: 50%; background: rgb(0 0 0 / 45%); border: 1px solid rgb(255 255 255 / 35%); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); transition: transform var(--dur) var(--ease-spring), background var(--dur-fast) var(--ease-out); }
	.glyph :global(svg) { display: block; }
	/* The logo sits as a block so no text line pushes it off centre. */
	.logo { position: absolute; right: 10px; bottom: 15px; display: flex; }
	.logo :global(svg), .logo :global(span) { display: block; }
	.bar { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgb(255 255 255 / 25%); }
	.bar > span { display: block; height: 100%; border-radius: 0 2px 2px 0; background: #e5484d; }
	.watched { position: absolute; left: 10px; top: 10px; display: flex; align-items: center; gap: 5px; height: 22px; box-sizing: border-box; padding: 0 8px; border-radius: 999px; background: rgb(0 0 0 / 55%); font: 600 11px/1 var(--font-ui); }
	.ecp:hover .glyph { transform: scale(1.1); background: rgb(0 0 0 / 60%); }
	:global(.still:has(> .ecp:hover) img) { transform: scale(1.04); }
	:global(.still:has(> .ecp) img) { transition: transform var(--dur-slow) var(--ease-out); }
	.ecp:focus-visible { outline: none; box-shadow: inset 0 0 0 2px #fff; }
	@media (prefers-reduced-motion: reduce) { .glyph { transition: none; } :global(.still:has(> .ecp) img) { transition: none; } }
</style>
