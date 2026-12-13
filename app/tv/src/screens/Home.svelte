<script module lang="ts">
	// Kept while the app runs, so coming back from a title lands where I left:
	// the tab, and the row and poster (or grid poster, genre and sort) in it.
	import type { GridPlace } from '../browse/Grid.svelte';
	import type { Tab } from '../browse/Tabs.svelte';
	type Kept = { tab: Tab; onTabs: boolean; row: number; at: Record<string, number>; tv: GridPlace; movies: GridPlace };
	const fresh = (): Kept => ({ tab: 'home', onTabs: false, row: 0, at: {}, tv: { genre: null, sort: 'added', at: 0 }, movies: { genre: null, sort: 'added', at: 0 } });
	const kept: Kept = fresh();
</script>

<script lang="ts">
	// Browsing: Home, TV, Movies and Explore as tabs along the top, with Search
	// and Account at the right. Resting on a tab fades its page in. The focused
	// title's art fills the screen behind every page.
	import { onMount, tick } from 'svelte';
	import { signOut, type Me } from '../lib/api.ts';
	import { dots, runtime } from '../lib/format.ts';
	import { gridTitles, homeRows, keptLibrary, library, type Title } from '../lib/library.ts';
	import type { Tab as TabId } from '../browse/Tabs.svelte';
	import { artOf, load as loadArt, warm as warmArt } from '../lib/artcache.ts';
	import { playing } from '../lib/playing.svelte.ts';
	import { focus, isBack } from '../lib/remote.ts';
	import { keys, open } from '../lib/screens.svelte.ts';
	import AccountPanel from '../browse/AccountPanel.svelte';
	import Backdrop from '../browse/Backdrop.svelte';
	import Grid from '../browse/Grid.svelte';
	import Tabs from '../browse/Tabs.svelte';
	import TopButtons from '../browse/TopButtons.svelte';
	import RowView from './Row.svelte';

	let { me, onsignedout, onsetup }: { me: Me; onsignedout: () => void; onsetup: () => void } = $props();

	const browsing = $derived(playing.mode === 'browse');
	const all = playing.mode === 'browse';
	const ROW_H = 440;

	let titles = $state<Title[]>(keptLibrary(all) ?? []);
	let loading = $state(!keptLibrary(all));
	let problem = $state('');
	let tab = $state<Tab>(kept.tab);
	let hero = $state<Title | null>(null);
	let artWait = $state(150);
	let rowAt = $state(kept.tab === 'home' ? kept.row : 0);
	let account = $state(false);
	let toast = $state('');
	let views: RowView[] = $state([]);
	let grids = $state<{ tv: Grid | null; movies: Grid | null }>({ tv: null, movies: null });
	// A page is built the first time its tab shows, then kept, so changing tab is only a fade.
	let built = $state<Record<Tab, boolean>>({ home: true, tv: kept.tab === 'tv', movies: kept.tab === 'movies', explore: kept.tab === 'explore' });
	const grid = $derived(tab === 'tv' || tab === 'movies' ? grids[tab] : null);
	let bar: HTMLElement;
	let before: HTMLElement | null = null;
	let toastTimer: ReturnType<typeof setTimeout> | undefined;

	const rows = $derived(homeRows(titles));
	const dim = $derived(tab === 'home' ? (rowAt > 0 ? 0.4 : 0) : tab === 'explore' ? 0.6 : 0.55);

	async function load(again = false) {
		loading = titles.length === 0;
		problem = '';
		try {
			titles = await library(all, again);
		} catch {
			problem = "The Library didn't load. Press OK to try again.";
		}
		loading = false;
	}

	function heroOf(t: Tab): Title | null {
		if (t === 'home') {
			const r = rows[Math.min(kept.row, rows.length - 1)];
			return r ? (r.titles[Math.min(kept.at[r.id] ?? 0, r.titles.length - 1)] ?? null) : null;
		}
		if (t === 'explore') return null;
		const p = kept[t];
		const list = gridTitles(titles, t, p.genre, p.sort);
		return list[Math.min(p.at, list.length - 1)] ?? null;
	}

	// Each tab's first picture, decoded ahead, so changing tab shows it at once.
	function warm() {
		for (const t of ['home', 'tv', 'movies'] as TabId[]) {
			const art = artOf(heroOf(t)?.backdrop ?? null);
			if (art) void loadArt(art.sharp).catch(() => undefined);
		}
	}

	function restore(onTabs = kept.onTabs) {
		if (onTabs) return focusTab(tab);
		if (tab === 'home') {
			const r = Math.min(kept.row, rows.length - 1);
			if (r >= 0 && rows[r]) views[r]?.focusAt(kept.at[rows[r].id] ?? 0);
			else focusTab(tab);
		} else if (tab === 'explore') focusTab(tab);
		else requestAnimationFrame(() => (grid ? grid.focusAt(kept[tab as 'tv' | 'movies'].at) : focusTab(tab)));
	}

	onMount(() => {
		// App may focus the first tab while the Library loads; where I was still wins.
		const wasOnTabs = kept.onTabs;
		void load().then(async () => {
			hero = heroOf(tab);
			warm();
			await tick();
			restore(wasOnTabs);
		});
		// Back closes a panel, then goes up to the tabs, then back to Home; on Home's tabs App asks whether to leave.
		const mine = (e: KeyboardEvent) => {
			if (!isBack(e)) return false;
			if (account) {
				closeAccount();
				return true;
			}
			if (grid && grid.back()) return true;
			const inBar = !!(document.activeElement && bar && bar.contains(document.activeElement));
			if (!inBar) {
				focusTab(tab);
				return true;
			}
			if (tab !== 'home') {
				switchTo('home');
				focusTab('home');
				return true;
			}
			return false;
		};
		keys.handler = mine;
		return () => {
			clearTimeout(toastTimer);
			if (keys.handler === mine) keys.handler = null;
		};
	});

	function focusTab(t: Tab) {
		requestAnimationFrame(() => bar && focus(bar.querySelector<HTMLElement>(`[data-tab="${t}"]`)));
	}

	function say(msg: string) {
		clearTimeout(toastTimer);
		toast = msg;
		toastTimer = setTimeout(() => (toast = ''), 2600);
	}

	// Moving onto a tab changes the page straight away: a short fade out, then
	// the new page and its art fade in together.
	function rest(t: Tab) {
		kept.onTabs = true;
		switchTo(t);
	}

	// OK on a tab: change at once, or, on the tab already showing, go down into its page.
	function pick(t: Tab) {
		if (t !== tab) return switchTo(t);
		restore(false);
	}

	function switchTo(t: Tab) {
		if (t === tab) return;
		built[t] = true;
		tab = t;
		kept.tab = t;
		rowAt = t === 'home' ? kept.row : 0;
		artWait = 0;
		hero = heroOf(t);
	}

	function openAccount() {
		before = document.activeElement as HTMLElement | null;
		account = true;
	}

	function closeAccount() {
		account = false;
		const el = before;
		requestAnimationFrame(() => el && el.isConnected && focus(el));
	}

	function rowFocused(i: number, t: Title) {
		kept.onTabs = false;
		artWait = 150;
		kept.row = i;
		const at = rows[i].titles.indexOf(t);
		kept.at[rows[i].id] = at;
		warmArt(rows[i].titles.slice(Math.max(0, at - 2), at + 3).map((x) => x.backdrop));
		rowAt = i;
		hero = t;
	}

	function gridFocused(t: Title) {
		kept.onTabs = false;
		artWait = 150;
		hero = t;
	}

	function openTitle(t: Title) {
		open({ name: 'title', id: t.id });
	}

	async function leave() {
		await signOut();
		Object.assign(kept, fresh());
		onsignedout();
	}
</script>

<div class="home">
	<Backdrop src={hero ? hero.backdrop : null} {dim} wait={artWait} />

	<div class="page" class:off={tab !== 'home'} data-nav-off={tab !== 'home' ? '' : undefined}>
			<div class="hero" class:gone={rowAt > 0}>
				{#if browsing}
					<div class="setup">
						<span>Playing isn't set up for you on this TV</span>
						<button class="btn small" data-nav onclick={onsetup}>Set it up</button>
					</div>
				{/if}
				{#if hero}
					{#if hero.logo}
						<img class="logo" src={hero.logo} alt={hero.name} />
					{:else}
						<h1>{hero.name}</h1>
					{/if}
					<p class="meta">{dots(hero.kind === 'show' ? 'Show' : 'Movie', hero.year, runtime(hero.runtime), hero.rating, hero.genres.slice(0, 3).join(', '))}</p>
					{#if hero.overview}<p class="overview">{hero.overview}</p>{/if}
				{/if}
			</div>
			<div class="rows">
				{#if loading}
					<p class="note">Loading the Library…</p>
				{:else if problem}
					<p class="note">{problem}</p>
					<button class="btn retry" data-nav data-nav-first onclick={() => load(true)}>Try again</button>
				{:else if rows.length === 0}
					<p class="note">
						{browsing ? 'The Library is empty.' : 'Nothing plays here yet. Link your Jellyfin account in HolyArrs (My account, Linked sign-ins) and tick "Keep me signed in to play here".'}
					</p>
				{:else}
					<div class="stack" style="transform: translateY({rowAt === 0 ? 0 : -(rowAt * ROW_H) - 300}px)">
						{#each rows as row, i (row.id)}
							<div class="slot" class:above={i < rowAt}>
								<RowView bind:this={views[i]} {row} onfocus={(t) => rowFocused(i, t)} onopen={openTitle} />
							</div>
						{/each}
					</div>
				{/if}
			</div>
	</div>
	{#if built.explore}
		<div class="page" class:off={tab !== 'explore'} data-nav-off={tab !== 'explore' ? '' : undefined}>
			<div class="soon">
				<h1>Explore</h1>
				<p class="overview">Trending and popular titles to request come in the next build.</p>
			</div>
		</div>
	{/if}
	{#each ['tv', 'movies'] as const as g (g)}
		{#if built[g]}
			<div class="page" class:off={tab !== g} data-nav-off={tab !== g ? '' : undefined}>
				<Grid bind:this={grids[g]} section={g} {titles} place={kept[g]} onfocus={gridFocused} onopen={openTitle} />
			</div>
		{/if}
	{/each}

	<div class="topbar" bind:this={bar}>
		<Tabs {tab} onrest={rest} onpick={pick} />
		<TopButtons onsearch={() => say('Search comes in the next build')} onaccount={openAccount} />
	</div>

	{#if account}
		<AccountPanel
			{me}
			{browsing}
			onsetup={() => {
				account = false;
				onsetup();
			}}
			onsignout={leave}
		/>
	{/if}

	{#if toast}<div class="toast" role="status">{toast}</div>{/if}
</div>

<style>
	.home {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		overflow: hidden;
	}
	.page {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		transition: opacity 0.12s ease;
	}
	/* A page out of view fades and then stops drawing; coming back it is shown
	   at once and fades in, so the two cross-fade. */
	.page.off {
		opacity: 0;
		visibility: hidden;
		transition:
			opacity 0.15s ease,
			visibility 0s linear 0.15s;
	}
	.topbar {
		position: absolute;
		top: 34px;
		left: 96px;
		right: 96px;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.hero {
		position: absolute;
		top: 170px;
		left: 96px;
		width: 900px;
		transition: opacity 0.25s ease;
	}
	.hero.gone {
		opacity: 0;
	}
	.hero h1,
	.hero p,
	.soon h1,
	.soon p {
		text-shadow: 0 2px 16px rgba(0, 0, 0, 0.6);
	}
	.setup {
		display: flex;
		align-items: center;
		margin-bottom: 26px;
		font-size: 24px;
	}
	.setup span {
		margin-right: 20px;
	}
	.btn.small {
		height: 52px;
		padding: 0 26px;
		font-size: 22px;
	}
	.logo {
		display: block;
		max-width: 620px;
		max-height: 150px;
		margin-bottom: 18px;
	}
	h1 {
		font-size: 64px;
		line-height: 1.05;
		margin: 0 0 14px;
	}
	.meta {
		margin: 0 0 12px;
		color: rgba(255, 255, 255, 0.82);
	}
	.overview {
		margin: 0;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: 27px;
		color: rgba(255, 255, 255, 0.9);
	}
	.rows {
		position: absolute;
		top: 495px;
		left: 0;
		right: 0;
		height: 1600px;
	}
	.stack {
		transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
		will-change: transform;
	}
	.slot {
		transition: opacity 0.2s ease;
	}
	.slot.above {
		opacity: 0;
	}
	.note {
		margin: 30px 96px 24px;
		max-width: 1300px;
	}
	.retry {
		margin-left: 96px;
	}
	.soon {
		position: absolute;
		top: 200px;
		left: 96px;
		width: 900px;
	}
	.toast {
		position: absolute;
		left: 50%;
		bottom: 64px;
		transform: translateX(-50%);
		padding: 18px 30px;
		border-radius: 18px;
		background: rgba(0, 0, 0, 0.85);
		border: 2px solid rgba(255, 255, 255, 0.15);
		font-size: 24px;
		font-weight: 500;
		white-space: nowrap;
	}
</style>
