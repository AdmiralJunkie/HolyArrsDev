<script module lang="ts">
	// Kept while the app runs, so coming back from a title lands where I left:
	// the section that was open, its row and poster, or Home's.
	import type { Place } from '../browse/Section.svelte';
	type Kept = { section: 'tv' | 'movies' | null; tile: number; onTile: boolean; home: Place; tv: Place; movies: Place };
	const fresh = (): Kept => ({ section: null, tile: 0, onTile: false, home: { row: 0, at: {} }, tv: { row: 0, at: {} }, movies: { row: 0, at: {} } });
	const kept: Kept = fresh();
</script>

<script lang="ts">
	// Home: a greeting, the TV, Movies and Explore tiles, and Recently added.
	// OK on a tile grows its section to fill the screen; Back shrinks it home.
	// Search and Account sit top right here and in every section.
	import { onMount } from 'svelte';
	import { signOut, type Me } from '../lib/api.ts';
	import { homeRows, keptLibrary, library, tilePosters, type Section, type Title } from '../lib/library.ts';
	import { playing } from '../lib/playing.svelte.ts';
	import { focus, isBack } from '../lib/remote.ts';
	import { keys, open } from '../lib/screens.svelte.ts';
	import AccountPanel from '../browse/AccountPanel.svelte';
	import Backdrop from '../browse/Backdrop.svelte';
	import SectionView, { type Go } from '../browse/Section.svelte';
	import TopButtons from '../browse/TopButtons.svelte';
	import RowView from './Row.svelte';

	let { me, onsignedout, onsetup }: { me: Me; onsignedout: () => void; onsetup: () => void } = $props();

	const browsing = $derived(playing.mode === 'browse');
	const all = playing.mode === 'browse';

	let titles = $state<Title[]>(keptLibrary(all) ?? []);
	let loading = $state(!keptLibrary(all));
	let problem = $state('');
	let hero = $state<Title | null>(null);
	let section = $state<Section | null>(kept.section);
	let anim = $state<'' | 'opening' | 'closing' | 'swap'>('');
	let account = $state(false);
	let toast = $state('');
	let views: RowView[] = $state([]);
	let tileEls: HTMLElement[] = $state([]);
	let page: HTMLElement;
	let before: HTMLElement | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let toastTimer: ReturnType<typeof setTimeout> | undefined;

	const rows = $derived(homeRows(titles));
	const tiles = $derived([
		{ go: 'tv' as const, label: 'TV', art: tilePosters(titles, 'tv'), soon: false },
		{ go: 'movies' as const, label: 'Movies', art: tilePosters(titles, 'movies'), soon: false },
		{ go: 'explore' as const, label: 'Explore', art: [] as string[], soon: true }
	]);
	const greeting = $derived(hello(new Date().getHours()));
	const newThisWeek = $derived(titles.filter((t) => t.addedAt && Date.now() - Date.parse(t.addedAt) < 7 * 864e5).length);

	function hello(h: number): string {
		return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
	}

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

	onMount(() => {
		void load().then(() => {
			const r = rows[0];
			if (r) hero = r.titles[Math.min(kept.home.at[r.id] ?? 0, r.titles.length - 1)] ?? null;
			if (section) return; // the section focuses itself
			if (kept.onTile || !r) requestAnimationFrame(() => focus(tileEls[kept.tile]));
			else requestAnimationFrame(() => views[0]?.focusAt(kept.home.at[r.id] ?? 0));
		});
		// Back closes Account, then shrinks an open section; on Home itself App asks whether to leave.
		const mine = (e: KeyboardEvent) => {
			if (!isBack(e)) return false;
			if (account) {
				closeAccount();
				return true;
			}
			if (section && anim !== 'closing') {
				close();
				return true;
			}
			return false;
		};
		keys.handler = mine;
		return () => {
			clearTimeout(timer);
			clearTimeout(toastTimer);
			if (keys.handler === mine) keys.handler = null;
		};
	});

	function say(msg: string) {
		clearTimeout(toastTimer);
		toast = msg;
		toastTimer = setTimeout(() => (toast = ''), 2600);
	}

	function openSection(s: Section, i: number) {
		clearTimeout(timer);
		kept[s] = { row: 0, at: {} };
		kept.tile = i;
		kept.section = s;
		section = s;
		anim = 'opening';
		timer = setTimeout(() => (anim = ''), 800);
	}

	function close() {
		if (!section) return;
		const i = section === 'tv' ? 0 : 1;
		kept.tile = i;
		kept.onTile = true;
		anim = 'closing';
		clearTimeout(timer);
		timer = setTimeout(() => {
			section = null;
			kept.section = null;
			anim = '';
			requestAnimationFrame(() => focus(tileEls[i]));
		}, 430);
	}

	function go(to: Go) {
		if (to === 'explore') return say('Explore comes in the next build');
		if (to === 'home') return close();
		if (to === section) return;
		clearTimeout(timer);
		kept[to] = { row: 0, at: {} };
		kept.tile = to === 'tv' ? 0 : 1;
		kept.section = to;
		section = to;
		anim = 'swap';
		timer = setTimeout(() => (anim = ''), 400);
	}

	function tileOk(i: number) {
		const t = tiles[i];
		if (t.go === 'explore') say('Explore comes in the next build');
		else openSection(t.go, i);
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

	function focused(i: number, t: Title) {
		kept.onTile = false;
		kept.home.row = i;
		kept.home.at[rows[i].id] = rows[i].titles.indexOf(t);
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

<div class="home" bind:this={page}>
	<Backdrop src={hero ? hero.backdrop : null} />

	<header>
		<div class="brand">HolyArrs</div>
		<TopButtons onsearch={() => say('Search comes in the next build')} onaccount={openAccount} />
	</header>

	<h1>{greeting}</h1>
	{#if browsing}
		<div class="setup">
			<span class="muted">Playing isn't set up for you on this TV</span>
			<button class="btn small" data-nav onclick={onsetup}>Set it up</button>
		</div>
	{:else if newThisWeek > 0}
		<p class="sub muted">{newThisWeek === 1 ? '1 new title' : newThisWeek + ' new titles'} this week</p>
	{/if}

	<div class="tiles">
		{#each tiles as t, i (t.go)}
			<button class="tile" data-nav data-nav-group="tiles" bind:this={tileEls[i]} style="left: {i * 588}px" onfocus={() => ((kept.onTile = true), (kept.tile = i))} onclick={() => tileOk(i)}>
				{#each t.art as src, k (k)}
					<img class="fan f{k}" {src} alt="" />
				{/each}
				<span class="shadeL"></span>
				{#if t.soon}<span class="soon">Next build</span>{/if}
				<span class="label">{t.label}</span>
			</button>
		{/each}
	</div>

	<div class="rows">
		{#if loading}
			<p class="note muted">Loading the Library…</p>
		{:else if problem}
			<p class="note">{problem}</p>
			<button class="btn retry" data-nav data-nav-first onclick={() => load(true)}>Try again</button>
		{:else if rows.length === 0}
			<p class="note">
				{browsing ? 'The Library is empty.' : 'Nothing plays here yet. Link your Jellyfin account in HolyArrs (My account, Linked sign-ins) and tick "Keep me signed in to play here".'}
			</p>
		{:else}
			{#each rows as row, i (row.id)}
				<RowView bind:this={views[i]} {row} onfocus={(t) => focused(i, t)} onopen={openTitle} />
			{/each}
		{/if}
	</div>

	{#if section}
		{#key section}
			<SectionView
				{section}
				{titles}
				place={kept[section]}
				{anim}
				tile={kept.tile}
				onswitch={go}
				onsearch={() => say('Search comes in the next build')}
				onaccount={openAccount}
				onopen={openTitle}
			/>
		{/key}
	{/if}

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
	header {
		position: absolute;
		top: 40px;
		left: 96px;
		right: 96px;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.brand {
		font-size: 34px;
		font-weight: 700;
		color: rgba(255, 255, 255, 0.78);
	}
	h1 {
		position: absolute;
		top: 136px;
		left: 96px;
		margin: 0;
		font-size: 60px;
		font-weight: 700;
		line-height: 1.1;
	}
	.sub,
	.setup {
		position: absolute;
		top: 214px;
		left: 96px;
		margin: 0;
		font-size: 24px;
	}
	.setup {
		top: 206px;
		display: flex;
		align-items: center;
	}
	.setup span {
		margin-right: 20px;
	}
	.btn.small {
		height: 52px;
		padding: 0 26px;
		font-size: 22px;
	}
	.tiles {
		position: absolute;
		top: 282px;
		left: 96px;
		width: 1800px;
		height: 270px;
	}
	.tile {
		position: absolute;
		top: 0;
		width: 552px;
		height: 264px;
		border-radius: 24px;
		overflow: hidden;
		background: #1a1a24;
		text-align: left;
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}
	.tile:focus {
		transform: scale(1.04);
		box-shadow:
			0 0 0 4px #0b0b10,
			0 0 0 9px #ffffff;
	}
	.fan {
		position: absolute;
		top: 27px;
		width: 138px;
		height: 207px;
		object-fit: cover;
		border-radius: 12px;
		box-shadow: 0 9px 27px rgba(0, 0, 0, 0.5);
	}
	.f0 {
		left: 225px;
		transform: rotate(-8deg);
	}
	.f1 {
		left: 294px;
	}
	.f2 {
		left: 363px;
		transform: rotate(8deg);
	}
	.shadeL {
		position: absolute;
		top: 0;
		left: 0;
		bottom: 0;
		width: 330px;
		background: linear-gradient(90deg, #1a1a24 55%, rgba(26, 26, 36, 0));
	}
	.soon {
		position: absolute;
		top: 24px;
		left: 30px;
		padding: 4px 12px;
		border-radius: 8px;
		background: rgba(255, 255, 255, 0.12);
		font-size: 18px;
		font-weight: 700;
		color: rgba(255, 255, 255, 0.75);
	}
	.label {
		position: absolute;
		left: 36px;
		bottom: 30px;
		font-size: 40px;
		font-weight: 700;
		color: #ffffff;
	}
	.rows {
		position: absolute;
		top: 594px;
		left: 0;
		right: 0;
		bottom: 0;
		overflow: hidden;
	}
	.note {
		margin: 30px 96px 24px;
		max-width: 1300px;
	}
	.retry {
		margin-left: 96px;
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
