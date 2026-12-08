<script module lang="ts">
	// Kept while the app runs, so coming back from a title is instant and
	// lands on the poster I left from.
	import type { Row as LibraryRow, Title } from '../lib/library.ts';
	let cached: LibraryRow[] | null = null;
	let place = { row: 0, at: {} as Record<string, number> };
</script>

<script lang="ts">
	// The home screen: the focused title's art and words at the top, rows of
	// posters below (Recently added, Movies, Shows). OK opens a title.
	import { onMount } from 'svelte';
	import { signOut, type Me } from '../lib/api.ts';
	import { loadLibrary, rowsOf } from '../lib/library.ts';
	import { dots, runtime } from '../lib/format.ts';
	import { focus } from '../lib/remote.ts';
	import { open } from '../lib/screens.svelte.ts';
	import RowView from './Row.svelte';

	let { me, onsignedout }: { me: Me; onsignedout: () => void } = $props();

	let rows = $state<LibraryRow[]>(cached ?? []);
	let loading = $state(!cached);
	let problem = $state('');
	let hero = $state<Title | null>(null);
	let rowAt = $state(place.row);
	let views: RowView[] = $state([]);
	let account: HTMLElement;

	const ROW_H = 440;

	async function load(again = false) {
		if (cached && !again) return;
		loading = !cached;
		problem = '';
		try {
			const titles = await loadLibrary();
			cached = rowsOf(titles);
			rows = cached;
		} catch {
			problem = "The Library didn't load. Press OK to try again.";
		}
		loading = false;
	}

	onMount(() => {
		void load().then(() => {
			// Back where I was: the same row and poster.
			const r = rows[Math.min(place.row, rows.length - 1)];
			if (!r) {
				requestAnimationFrame(() => focus(account));
				return;
			}
			rowAt = Math.min(place.row, rows.length - 1);
			requestAnimationFrame(() => views[rowAt]?.focusAt(place.at[r.id] ?? 0));
		});
	});

	function focused(i: number, t: Title) {
		rowAt = i;
		place.row = i;
		place.at[rows[i].id] = rows[i].titles.indexOf(t);
		hero = t;
	}

	async function leave() {
		await signOut();
		cached = null;
		place = { row: 0, at: {} };
		onsignedout();
	}
</script>

<div class="home">
	{#if hero && hero.backdrop}
		{#key hero.id}
			<img class="backdrop" src={hero.backdrop} alt="" />
		{/key}
	{/if}
	<div class="fade"></div>

	<header>
		<div class="brand">HolyArrs</div>
		<button class="btn small" data-nav bind:this={account} onclick={leave}>Sign out {me.name}</button>
	</header>

	<div class="hero">
		{#if hero}
			{#if hero.logo}
				<img class="logo" src={hero.logo} alt={hero.name} />
			{:else}
				<h1>{hero.name}</h1>
			{/if}
			<p class="meta muted">{dots(hero.kind === 'show' ? 'Show' : 'Movie', hero.year, runtime(hero.runtime), hero.rating, hero.genres.slice(0, 3).join(', '))}</p>
			{#if hero.overview}<p class="overview">{hero.overview}</p>{/if}
		{/if}
	</div>

	<div class="rows">
		{#if loading}
			<p class="note muted">Loading the Library…</p>
		{:else if problem}
			<p class="note">{problem}</p>
			<button class="btn retry" data-nav data-nav-first onclick={() => load(true)}>Try again</button>
		{:else if rows.length === 0}
			<p class="note">
				Nothing plays here yet. Link your Jellyfin account in HolyArrs (My account, Linked sign-ins) and tick "Keep me signed in to play here".
			</p>
		{:else}
			<div class="stack" style="transform: translateY({-rowAt * ROW_H}px)">
				{#each rows as row, i (row.id)}
					<RowView bind:this={views[i]} {row} onfocus={(t) => focused(i, t)} onopen={(t) => open({ name: 'title', id: t.id })} />
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.home {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
	}
	.backdrop {
		position: absolute;
		top: 0;
		right: 0;
		width: 1440px;
		height: 810px;
		object-fit: cover;
		animation: in 0.4s ease;
	}
	@keyframes in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	.fade {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background:
			linear-gradient(90deg, #0b0b10 22%, rgba(11, 11, 16, 0.6) 48%, rgba(11, 11, 16, 0) 75%),
			linear-gradient(0deg, #0b0b10 38%, rgba(11, 11, 16, 0) 62%);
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
	.btn.small {
		height: 56px;
		padding: 0 28px;
		font-size: 24px;
		margin-right: 0;
	}
	.hero {
		position: absolute;
		top: 150px;
		left: 96px;
		width: 900px;
	}
	.logo {
		display: block;
		max-width: 620px;
		max-height: 170px;
		margin-bottom: 20px;
	}
	h1 {
		font-size: 72px;
		line-height: 1.05;
		margin: 0 0 16px;
	}
	.meta {
		margin: 0 0 14px;
	}
	.overview {
		margin: 0;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: 28px;
		color: rgba(244, 244, 246, 0.86);
	}
	.rows {
		position: absolute;
		top: 580px;
		left: 0;
		right: 0;
		bottom: 0;
		overflow: hidden;
	}
	.stack {
		transition: transform 0.25s ease;
	}
	.note {
		margin: 40px 96px 24px;
		max-width: 1300px;
	}
	.retry {
		margin-left: 96px;
	}
</style>
