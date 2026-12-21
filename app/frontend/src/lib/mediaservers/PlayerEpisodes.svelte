<script lang="ts">
	// HolyArrsDev: the player's Episodes panel (design F3, in the D side panel's look). It opens on the season
	// playing; "‹ Seasons" lists every season the server has, specials last, each with its picture (its first
	// episode's still), how much I've watched and a red bar. An episode row has its still with my progress in red,
	// NOW PLAYING on the one playing, its code and name, and its length, the minutes left or Watched. Picking one
	// plays it on the same server; picking the one playing just closes the panel. The list is the server's, asked
	// each time the panel opens (resume points move while I watch); pictures and words are TMDB's (PlayerArt).
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { sized } from '#lib/core/tmdb-image.ts';
	import PlayerIcon from './PlayerIcon.svelte';
	import { epCode, episodeList, type Episode } from './player-api.ts';
	import type { PlayerArt } from './player-art.svelte.ts';
	import { progress, rowState, sameEpisode, seasonEpisodes, seasonsOf } from './player-episodes.ts';

	let { titleId, server, now, art, onplay, onclose }: { titleId: number; server?: number; now: Episode | null; art: PlayerArt; onplay: (e: Episode) => void; onclose: () => void } = $props();

	let eps = $state.raw<Episode[] | null>(null);
	let failed = $state(false);
	let view = $state<'season' | 'seasons'>('season');
	let season = $state(0);
	// Stills by "season:episode", filled as rows show.
	let stills = $state<Record<string, string>>({});
	let head = $state<HTMLElement>();

	const seasons = $derived(eps ? seasonsOf(eps) : []);
	const shown = $derived(eps ? seasonEpisodes(eps, season) : []);
	const seasonName = (n: number) => (n === 0 ? t('mediaservers.player.specials') : t('mediaservers.player.seasonN', { n }));

	$effect(() => {
		let live = true;
		void episodeList(titleId, server).then(
			(list) => {
				if (!live) return;
				eps = list;
				const all = seasonsOf(list);
				season = now && all.some((s) => s.season === now.season) ? now.season : (all[0]?.season ?? 0);
			},
			() => live && (failed = true)
		);
		return () => {
			live = false;
		};
	});

	// The stills of what shows: a season's episodes, or each season's first episode.
	$effect(() => {
		const want = view === 'season' ? shown : seasons.map((s) => s.first);
		for (const e of want) {
			const k = `${e.season}:${e.episode}`;
			if (k in stills) continue;
			stills[k] = '';
			void art.episode(e.season, e.episode).then((a) => a.still && (stills[k] = a.still));
		}
	});

	$effect(() => {
		void view;
		void season;
		queueMicrotask(() => head?.focus());
	});

	function pick(n: number) {
		season = n;
		view = 'season';
	}

	function meta(e: Episode): string {
		const s = rowState(e);
		if (s.kind === 'watched') return t('mediaservers.player.watched');
		if (s.kind === 'left') return t('mediaservers.player.minLeft', { n: s.minutes });
		if (s.kind === 'length') return t('mediaservers.player.minutes', { n: s.minutes });
		return '';
	}

	function key(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		e.preventDefault();
		e.stopPropagation();
		if (view === 'season' && seasons.length > 1) view = 'seasons';
		else onclose();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="panel" aria-label={t('mediaservers.player.episodes')} onkeydown={key} data-testid="player-episodes">
	<header>
		{#if view === 'season' && seasons.length > 1}
			<button type="button" class="back" onclick={() => (view = 'seasons')} data-testid="player-seasons-back"><PlayerIcon name="back" size={18} />{t('mediaservers.player.seasons')}</button>
		{/if}
		<h2 bind:this={head} tabindex="-1">{view === 'seasons' ? t('mediaservers.player.seasons') : eps ? seasonName(season) : t('mediaservers.player.episodes')}</h2>
		<button type="button" class="x" aria-label={t('mediaservers.player.closeEpisodes')} title={t('mediaservers.player.closeEpisodes')} onclick={onclose} data-testid="player-episodes-close"><PlayerIcon name="close" size={20} /></button>
	</header>
	<div class="list">
		{#if failed}
			<p class="note" role="alert">{t('mediaservers.player.episodesFailed')}</p>
		{:else if !eps}
			<p class="note" role="status">{t('mediaservers.player.episodesLoading')}</p>
		{:else if view === 'seasons'}
			<ul>
				{#each seasons as s (s.season)}
					{@const pic = stills[`${s.first.season}:${s.first.episode}`]}
					<li>
						<button type="button" class="row season" class:on={now?.season === s.season} onclick={() => pick(s.season)} data-testid="player-season">
							<span class="pic small">{#if pic}<img src={sized(pic, 'backdrop', 300)} alt="" decoding="async" loading="lazy" />{/if}</span>
							<span class="words">
								<b>{seasonName(s.season)}</b>
								<small>{s.watched >= s.count ? t('mediaservers.player.allWatched') : t('mediaservers.player.watchedOf', { n: s.watched, of: s.count })}</small>
								<span class="bar" aria-hidden="true"><i style:width="{(s.watched / s.count) * 100}%"></i></span>
							</span>
							<PlayerIcon name="chevronRight" size={20} />
						</button>
					</li>
				{/each}
			</ul>
		{:else}
			<ul>
				{#each shown as e (e.episode)}
					{@const pic = stills[`${e.season}:${e.episode}`]}
					{@const playing = sameEpisode(now, e)}
					{@const p = progress(e)}
					<li>
						<button type="button" class="row" class:on={playing} aria-current={playing ? 'true' : undefined} aria-label={e.name ? t('mediaservers.player.playEpisodeNamed', { ep: epCode(e), name: e.name }) : t('mediaservers.player.playEpisode', { ep: epCode(e) })} onclick={() => (playing ? onclose() : onplay(e))} data-testid="player-episode-row">
							<span class="pic">
								{#if pic}<img src={sized(pic, 'backdrop', 300)} alt="" decoding="async" loading="lazy" />{/if}
								{#if playing}<span class="now">{t('mediaservers.player.nowPlaying')}</span>{/if}
								{#if p > 0}<span class="bar on-pic" aria-hidden="true"><i style:width="{p * 100}%"></i></span>{/if}
							</span>
							<span class="words">
								<b dir="auto">{epCode(e)}{#if e.name}{' · '}{e.name}{/if}</b>
								<small>{meta(e)}</small>
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</aside>

<style>
	/* Design D's side panel: on the right, the dock narrows beside it. Solid, not frosted (as the Settings panel). */
	.panel { position: absolute; z-index: 3; top: 16px; right: 16px; bottom: 16px; width: min(376px, calc(100vw - 32px)); display: flex; flex-direction: column; border-radius: 18px; background: rgb(14 14 20 / 92%); border: 1px solid rgb(255 255 255 / 12%); color: #fff; animation: in 0.22s cubic-bezier(.2, .8, .2, 1) both; will-change: opacity, transform; }
	@keyframes in { from { opacity: 0; transform: translateX(24px); } }
	header { display: flex; align-items: center; gap: 6px; padding: 12px 10px 10px 16px; }
	h2 { flex: 1; min-width: 0; margin: 0; font: 600 17px/1.3 var(--font-ui); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; outline: none; }
	.back { flex: none; display: inline-flex; align-items: center; gap: 2px; height: 32px; margin-left: -6px; padding: 0 12px 0 6px; border: 0; border-radius: 999px; background: rgb(255 255 255 / 10%); color: #fff; font: 500 13px/1 var(--font-ui); cursor: pointer; }
	.back:hover { background: rgb(255 255 255 / 18%); }
	.x { flex: none; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: #fff; cursor: pointer; }
	.x:hover { background: rgb(255 255 255 / 14%); }
	button:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	.list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 6px 10px 10px; }
	/* The HolyArrs pill scroll bar (as the Downloads pickers), in white for the dark panel. */
	.list::-webkit-scrollbar { width: 12px; background: transparent; }
	.list::-webkit-scrollbar-track { margin: 4px; border: 3px solid transparent; border-radius: 12px; background: rgb(255 255 255 / 6%) padding-box; }
	.list::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
	.list::-webkit-scrollbar-thumb { border: 3px solid transparent; border-radius: 12px; background: rgb(255 255 255 / 26%) padding-box; }
	.list::-webkit-scrollbar-thumb:hover { background: rgb(255 255 255 / 40%) padding-box; }
	@supports not selector(::-webkit-scrollbar) { .list { scrollbar-width: thin; scrollbar-color: rgb(255 255 255 / 24%) transparent; } }
	ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 2px; }
	.row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px; border: 0; border-radius: 12px; background: transparent; color: inherit; text-align: start; cursor: pointer; }
	.row:hover { background: rgb(255 255 255 / 8%); }
	.row.on { background: rgb(255 255 255 / 12%); }
	.pic { position: relative; flex: none; width: 128px; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: rgb(255 255 255 / 8%); }
	.pic.small { width: 96px; }
	.pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.now { position: absolute; inset: 0; display: grid; place-items: center; background: rgb(0 0 0 / 55%); font: 700 10px/1 var(--font-ui); letter-spacing: .1em; text-transform: uppercase; }
	.words { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
	b { font: 600 14px/1.35 var(--font-ui); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	small { font: 400 12px/1.3 var(--font-ui); opacity: 0.7; }
	.bar { display: block; height: 3px; border-radius: 999px; background: rgb(255 255 255 / 22%); overflow: hidden; }
	.bar i { display: block; height: 100%; border-radius: 999px; background: #e5484d; }
	.bar.on-pic { position: absolute; left: 0; right: 0; bottom: 0; border-radius: 0; }
	.season :global(svg) { flex: none; opacity: 0.6; }
	.note { margin: 24px 8px; font: 400 14px/1.5 var(--font-ui); opacity: 0.75; }
	@media (max-width: 640px) { .panel { top: 8px; right: 8px; bottom: 8px; width: calc(100vw - 16px); } .pic { width: 112px; } }
	@media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
</style>
