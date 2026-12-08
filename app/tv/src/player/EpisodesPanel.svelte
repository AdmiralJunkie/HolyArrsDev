<script lang="ts">
	// The player's Episodes panel: the web app's design F3 (in its side panel's look) at TV size. It opens on the
	// season playing, with focus on the episode playing; "‹ Seasons" lists every season the server has, specials last,
	// each with its picture (its first episode's still), how much I've watched and a red bar. An episode row has its
	// still with my progress in red, NOW PLAYING on the one playing, its code and name, and its length, the minutes
	// left or Watched. Picking one plays it on the same server; picking the one playing just closes the panel. The
	// list is the server's, asked each time the panel opens (resume points move while I watch); pictures and words
	// are TMDB's.
	//
	// The remote: Up and Down move along the list (it scrolls to keep focus in view), OK picks, Back goes from a
	// season to the seasons, then closes (Player.svelte calls back()).
	import { onMount, tick } from 'svelte';
	import { epCode } from '../lib/format.ts';
	import { episodesOf, type Episode } from '../lib/playback.ts';
	import { focus } from '../lib/remote.ts';
	import { episodeArt, sized } from './art.ts';
	import { progress, rowLine, sameEpisode, seasonEpisodes, seasonsOf } from './episodes.ts';
	import Icon from './Icon.svelte';
	import { scrollOnFocus } from './scrollin.ts';

	let { titleId, server, now, tmdb, onplay, onclose }: { titleId: number; server?: number; now: Episode | null; tmdb: string; onplay: (e: Episode) => void; onclose: () => void } = $props();

	let eps = $state.raw<Episode[] | null>(null);
	let failed = $state(false);
	let view = $state<'season' | 'seasons'>('season');
	let season = $state(0);
	// Stills by "season:episode", filled as rows show.
	let stills = $state<Record<string, string>>({});
	let box: HTMLElement;
	let list: HTMLElement;

	const seasons = $derived(eps ? seasonsOf(eps) : []);
	const shown = $derived(eps ? seasonEpisodes(eps, season) : []);
	const seasonName = (n: number) => (n === 0 ? 'Specials' : `Season ${n}`);

	onMount(() => {
		let live = true;
		focus(box.querySelector<HTMLElement>('[data-nav]'));
		episodesOf(titleId, server).then(
			(got) => {
				if (!live) return;
				eps = got;
				const all = seasonsOf(got);
				season = now && all.some((s) => s.season === now.season) ? now.season : all.length ? all[0].season : 0;
				void land();
			},
			() => {
				if (live) failed = true;
			}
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
			void episodeArt(tmdb, e.season, e.episode).then((a) => {
				if (a.still) stills[k] = a.still;
			});
		}
	});

	/** Focus on the row that matters in this view: the episode playing (else the first), or the season shown. */
	async function land() {
		await tick();
		list.scrollTop = 0;
		const el = list.querySelector<HTMLElement>('.row.on') || list.querySelector<HTMLElement>('.row');
		if (el) {
			focus(el);
			el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		}
	}

	function pick(n: number) {
		season = n;
		view = 'season';
		void land();
	}

	function showSeasons() {
		view = 'seasons';
		void land();
	}

	/** Back: from a season to the seasons (when there are several). False: nothing to go back to, close. */
	export function back(): boolean {
		if (view === 'season' && seasons.length > 1) {
			showSeasons();
			return true;
		}
		return false;
	}
</script>

<aside class="panel" aria-label="Episodes" data-nav-modal bind:this={box}>
	<header>
		{#if view === 'season' && seasons.length > 1}
			<button type="button" class="back" data-nav onclick={showSeasons}><Icon name="back" size={29} />Seasons</button>
		{/if}
		<h2>{view === 'seasons' ? 'Seasons' : eps ? seasonName(season) : 'Episodes'}</h2>
		<button type="button" class="x" data-nav aria-label="Close episodes" onclick={onclose}><Icon name="close" size={32} /></button>
	</header>
	<div class="list" bind:this={list} onfocusin={scrollOnFocus}>
		{#if failed}
			<p class="note" role="alert">Couldn’t load the episodes. Close this and try again.</p>
		{:else if !eps}
			<p class="note" role="status">Loading episodes…</p>
		{:else if view === 'seasons'}
			<ul>
				{#each seasons as s (s.season)}
					{@const pic = stills[`${s.first.season}:${s.first.episode}`]}
					<li>
						<button type="button" class="row season" class:on={season === s.season} data-nav onclick={() => pick(s.season)}>
							<span class="pic small">{#if pic}<img src={sized(pic, 300)} alt="" decoding="async" />{/if}</span>
							<span class="words">
								<b>{seasonName(s.season)}</b>
								<small>{s.watched >= s.count ? 'All watched' : `${s.watched} of ${s.count} watched`}</small>
								<span class="bar" aria-hidden="true"><i style="width: {(s.watched / s.count) * 100}%"></i></span>
							</span>
							<Icon name="chevronRight" size={32} />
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
						<button type="button" class="row" class:on={playing} aria-current={playing ? 'true' : undefined} data-nav onclick={() => (playing ? onclose() : onplay(e))}>
							<span class="pic">
								{#if pic}<img src={sized(pic, 300)} alt="" decoding="async" />{/if}
								{#if playing}<span class="now">Now playing</span>{/if}
								{#if p > 0}<span class="bar on-pic" aria-hidden="true"><i style="width: {p * 100}%"></i></span>{/if}
							</span>
							<span class="words">
								<b dir="auto">{epCode(e) + (e.name ? ' · ' + e.name : '')}</b>
								<small>{rowLine(e)}</small>
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</aside>

<style>
	/* The web app's side panel at 1.6 times its size: frosted, on the right; the dock narrows beside it. */
	.panel {
		position: absolute;
		z-index: 5;
		top: 26px;
		right: 26px;
		bottom: 26px;
		width: 602px;
		display: flex;
		flex-direction: column;
		border-radius: 29px;
		background: rgb(14 14 20 / 80%);
		-webkit-backdrop-filter: blur(38px);
		backdrop-filter: blur(38px);
		border: 2px solid rgb(255 255 255 / 12%);
		color: #ffffff;
		animation: in 0.22s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes in {
		from {
			opacity: 0;
			transform: translateX(38px);
		}
	}
	header {
		display: flex;
		align-items: center;
		padding: 19px 16px 16px 26px;
	}
	header > * {
		margin-right: 10px;
	}
	header > *:last-child {
		margin-right: 0;
	}
	h2 {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-size: 27px;
		font-weight: 600;
		line-height: 1.3;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.back {
		flex: none;
		display: flex;
		align-items: center;
		height: 51px;
		margin-left: -10px;
		padding: 0 19px 0 10px;
		border-radius: 26px;
		background: rgb(255 255 255 / 10%);
		color: #ffffff;
		font-size: 21px;
		font-weight: 500;
	}
	.x {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 58px;
		height: 58px;
		border-radius: 50%;
		background: transparent;
		color: #ffffff;
	}
	.back:focus,
	.x:focus {
		background: rgb(255 255 255 / 22%);
		box-shadow: 0 0 0 4px #ffffff;
	}
	.list {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding: 6px 16px 16px;
	}
	.list::-webkit-scrollbar {
		width: 0;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		margin-bottom: 3px;
	}
	.row {
		width: 100%;
		display: flex;
		align-items: center;
		padding: 13px;
		border-radius: 19px;
		background: transparent;
		color: inherit;
		text-align: left;
		transition: background-color 0.15s ease;
	}
	.row.on {
		background: rgb(255 255 255 / 12%);
	}
	.row:focus {
		background: rgb(255 255 255 / 22%);
		box-shadow: 0 0 0 4px #ffffff;
	}
	.pic {
		position: relative;
		flex: none;
		width: 205px;
		height: 115px;
		margin-right: 19px;
		border-radius: 13px;
		overflow: hidden;
		background: rgb(255 255 255 / 8%);
	}
	.pic.small {
		width: 154px;
		height: 87px;
	}
	.pic img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.now {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: rgb(0 0 0 / 55%);
		font-size: 16px;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
	}
	.words {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	b {
		font-size: 22px;
		font-weight: 600;
		line-height: 1.35;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	small {
		margin-top: 6px;
		font-size: 19px;
		line-height: 1.3;
		opacity: 0.7;
	}
	.bar {
		display: block;
		height: 5px;
		margin-top: 8px;
		border-radius: 3px;
		background: rgb(255 255 255 / 22%);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: 3px;
		background: #e5484d;
	}
	.bar.on-pic {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		margin: 0;
		border-radius: 0;
	}
	.season :global(svg) {
		flex: none;
		margin-left: 10px;
		opacity: 0.6;
	}
	.note {
		margin: 38px 13px;
		font-size: 22px;
		line-height: 1.5;
		opacity: 0.75;
	}
</style>
