<script lang="ts">
	// A title's page: its art and words, Play (or Resume and From the beginning),
	// and for a show its seasons and episodes, each playable.
	import { onMount } from 'svelte';
	import { loadTitle, type Title } from '../lib/library.ts';
	import { dots, epCode, minutesLeft, runtime, TICKS } from '../lib/format.ts';
	import { canPlay, episodesOf, offerResume, whyNot, type Episode, type Playable } from '../lib/playback.ts';
	import { focus, focusFirst } from '../lib/remote.ts';
	import { open } from '../lib/screens.svelte.ts';
	import { playing } from '../lib/playing.svelte.ts';
	import { artOf } from '../lib/artcache.ts';

	let { id }: { id: number } = $props();

	let title = $state<Title | null>(null);
	const art = $derived(title ? artOf(title.backdrop) : null);
	let sharpIn = $state(false);
	let play = $state<Playable | null>(null);
	let episodes = $state<Episode[]>([]);
	let season = $state<number | null>(null);
	let problem = $state('');
	let page: HTMLElement;
	let scroller: HTMLElement;

	const isShow = $derived(title?.kind === 'show');
	const resumeTicks = $derived(play?.resume_ticks ?? 0);
	const runtimeTicks = $derived(play?.runtime_ticks ?? 0);
	const resumable = $derived(!!play?.playable && offerResume(resumeTicks, runtimeTicks));
	const nextEp = $derived(play?.episode);
	const seasons = $derived(Array.from(new Set(episodes.map((e) => e.season))).sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b)));
	const inSeason = $derived(episodes.filter((e) => e.season === season));

	onMount(() => {
		void (async () => {
			try {
				const [t, p] = await Promise.all([loadTitle(id), canPlay(id)]);
				title = t;
				play = p;
				if (t.kind === 'show' && p.playable) {
					episodes = await episodesOf(id, p.server);
					season = p.episode ? p.episode.season : (seasons[0] ?? null);
				}
			} catch {
				problem = "This title didn't load. Press Back and try again.";
			}
			requestAnimationFrame(() => focusFirst(page));
		})();
	});

	function start(fromSeconds: number, ep?: Episode) {
		if (!title) return;
		open({
			name: 'player',
			id,
			title: title.name,
			startSeconds: fromSeconds,
			server: play?.server,
			episode: ep ? { season: ep.season, episode: ep.episode } : nextEp ? { season: nextEp.season, episode: nextEp.episode } : undefined
		});
	}

	function playEpisode(e: Episode) {
		const resume = !e.played && offerResume(e.resume_ticks, e.runtime_ticks);
		start(resume ? e.resume_ticks / TICKS : 0, e);
	}

	/** Keeps the focused part of the page in view as focus moves down into the episodes. */
	function reveal(el: HTMLElement) {
		const top = el.offsetTop;
		const wanted = Math.max(0, top - 520);
		scroller.style.transform = `translateY(${-wanted}px)`;
	}

	function epLine(e: Episode): string {
		if (e.played) return 'Watched';
		if (offerResume(e.resume_ticks, e.runtime_ticks)) return minutesLeft(e.resume_ticks, e.runtime_ticks);
		return e.runtime_ticks > 0 ? `${Math.round(e.runtime_ticks / TICKS / 60)} min` : '';
	}

	function pickSeason(n: number) {
		season = n;
	}

	$effect(() => {
		// A new season list: focus stays on its tab, the list starts at the top.
		void season;
		if (scroller && document.activeElement && document.activeElement.closest('.seasons')) scroller.style.transform = '';
	});
</script>

<div class="page" bind:this={page}>
	{#if art}
		<!-- the quick copy at once, the sharp 1920 copy fading in over it when it arrives -->
		<img class="backdrop" src={art.quick} alt="" />
		{#if art.sharp !== art.quick}
			<img class="backdrop sharp" class:in={sharpIn} src={art.sharp} alt="" onload={() => (sharpIn = true)} />
		{/if}
	{/if}
	<div class="fade"></div>

	<div class="scroller" bind:this={scroller}>
		{#if problem}
			<p class="intro">{problem}</p>
		{:else if title}
			<div class="intro">
				{#if title.logo}
					<img class="logo" src={title.logo} alt={title.name} />
				{:else}
					<h1>{title.name}</h1>
				{/if}
				<p class="meta muted">{dots(title.year, runtime(title.runtime), title.rating, title.genres.slice(0, 3).join(', '))}</p>
				{#if title.overview}<p class="overview">{title.overview}</p>{/if}

				<div class="acts" onfocusin={() => (scroller.style.transform = '')}>
					{#if play && play.playable}
						{#if resumable}
							<button class="btn" data-nav data-nav-first onclick={() => start(resumeTicks / TICKS)}>
								<span class="glyph">▶</span>Resume{isShow && nextEp ? ' ' + epCode(nextEp) : ''}
							</button>
							<button class="btn" data-nav onclick={() => start(0)}>From the beginning</button>
						{:else}
							<button class="btn" data-nav data-nav-first onclick={() => start(0)}>
								<span class="glyph">▶</span>Play{isShow && nextEp ? ' ' + epCode(nextEp) : ''}
							</button>
						{/if}
						{#if resumable && runtimeTicks > 0}
							<div class="left muted">{minutesLeft(resumeTicks, runtimeTicks)}</div>
						{/if}
					{:else if play && playing.mode === 'browse'}
						<p class="why">Playing isn't set up for you on this TV. Open Account, top right on Home, and choose Set up playing on this TV.</p>
					{:else if play}
						<p class="why">{whyNot(play.reason)}</p>
					{/if}
				</div>
			</div>

			{#if isShow && episodes.length}
				<div class="seasons">
					{#each seasons as n (n)}
						<button class="tab" class:on={n === season} data-nav data-nav-group="seasons" onfocus={(e) => (pickSeason(n), reveal(e.currentTarget))}>
							{n === 0 ? 'Specials' : `Season ${n}`}
						</button>
					{/each}
				</div>
				<div class="episodes">
					{#each inSeason as e (e.season + ':' + e.episode)}
						<button class="ep" data-nav data-nav-group="episodes" onfocus={(ev) => reveal(ev.currentTarget)} onclick={() => playEpisode(e)}>
							<span class="code">{epCode(e)}</span>
							<span class="body">
								<span class="name">{e.name || epCode(e)}</span>
								<span class="sub muted">{epLine(e)}</span>
							</span>
							{#if e.played}
								<span class="tick">✓</span>
							{:else if offerResume(e.resume_ticks, e.runtime_ticks)}
								<span class="bar progress"><span style="width: {Math.round((e.resume_ticks / e.runtime_ticks) * 100)}%"></span></span>
							{/if}
						</button>
					{/each}
				</div>
			{/if}
		{:else}
			<p class="intro muted">Loading…</p>
		{/if}
	</div>
</div>

<style>
	.page {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}
	.backdrop.sharp {
		opacity: 0;
		transition: opacity 0.4s ease;
	}
	.backdrop.sharp.in {
		opacity: 1;
	}
	.backdrop {
		position: absolute;
		top: 0;
		right: 0;
		width: 1920px;
		height: 1080px;
		object-fit: cover;
	}
	.fade {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background:
			linear-gradient(90deg, #0b0b10 18%, rgba(11, 11, 16, 0.75) 45%, rgba(11, 11, 16, 0.15) 80%),
			linear-gradient(0deg, rgba(11, 11, 16, 0.9) 0%, rgba(11, 11, 16, 0) 50%);
	}
	.scroller {
		position: relative;
		padding: 150px 96px 120px;
		transition: transform 0.25s ease;
	}
	.intro {
		width: 1000px;
	}
	.logo {
		display: block;
		max-width: 680px;
		max-height: 200px;
		margin-bottom: 24px;
	}
	h1 {
		font-size: 80px;
		line-height: 1.05;
		margin: 0 0 20px;
	}
	.meta {
		margin: 0 0 18px;
	}
	.overview {
		margin: 0 0 40px;
		display: -webkit-box;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		-webkit-box-orient: vertical;
		overflow: hidden;
		color: rgba(244, 244, 246, 0.88);
	}
	.acts {
		display: flex;
		align-items: center;
	}
	.left {
		font-size: 26px;
	}
	.why {
		margin: 0;
		max-width: 1000px;
	}
	.seasons {
		margin-top: 72px;
		white-space: nowrap;
	}
	.tab {
		height: 60px;
		padding: 0 28px;
		margin-right: 12px;
		border-radius: 30px;
		font-size: 26px;
		color: rgba(244, 244, 246, 0.7);
		border: 2px solid transparent;
	}
	.tab.on {
		color: #ffffff;
		border-color: rgba(255, 255, 255, 0.4);
	}
	.tab:focus {
		background: #ffffff;
		color: #0b0b10;
	}
	.episodes {
		margin-top: 28px;
		width: 1200px;
	}
	.ep {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: 104px;
		margin-bottom: 12px;
		padding: 16px 28px;
		box-sizing: border-box;
		border-radius: 18px;
		background: rgba(255, 255, 255, 0.06);
		text-align: left;
		transition:
			transform 0.15s ease,
			background-color 0.15s ease;
	}
	.ep:focus {
		background: rgba(255, 255, 255, 0.18);
		box-shadow: 0 0 0 4px #ffffff;
		transform: scale(1.02);
	}
	.code {
		width: 140px;
		flex: none;
		font-weight: 600;
		color: rgba(244, 244, 246, 0.7);
	}
	.body {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.name {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sub {
		font-size: 24px;
	}
	.tick {
		margin-left: 24px;
		color: #5fd38d;
		font-size: 32px;
	}
	.progress {
		width: 160px;
		margin-left: 24px;
		flex: none;
	}
</style>
