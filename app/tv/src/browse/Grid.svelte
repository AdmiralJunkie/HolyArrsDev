<script lang="ts">
	// The TV and Movies tabs: every show or movie as a poster wall, with Genre
	// and Sort above it. Only the rows near the focused one are drawn, so a
	// library of hundreds stays quick on the TV.
	import { dots, runtime } from '../lib/format.ts';
	import { genresOf, gridTitles, posterUrl, type Section, type Sort, type Title } from '../lib/library.ts';
	import { untrack } from 'svelte';
	import Icon from '../player/Icon.svelte';
	import { focus, focusFirst } from '../lib/remote.ts';
	import { warm } from '../lib/artcache.ts';

	export type GridPlace = { genre: string | null; sort: Sort; at: number };

	let { section, titles, place, onfocus, onopen }: { section: Section; titles: Title[]; place: GridPlace; onfocus: (t: Title) => void; onopen: (t: Title) => void } = $props();

	const COLS = 8;
	const STEP_X = 201;
	const STEP_Y = 340;
	const SORTS: Record<Sort, string> = { added: 'Recently added', name: 'A–Z' };

	// place is kept by Home across visits but isn't reactive; these are, and write back to it.
	let genre = $state<string | null>(untrack(() => place.genre));
	let sort = $state<Sort>(untrack(() => place.sort));
	let at = $state(-1);
	let picker = $state<'genre' | 'sort' | null>(null);
	let wall: HTMLElement;
	let box: HTMLElement;
	let panel = $state<HTMLElement | null>(null);
	let chip: HTMLElement | null = null;

	const list = $derived(gridTitles(titles, section, genre, sort));
	const genres = $derived(genresOf(titles, section));
	const row = $derived(at < 0 ? 0 : Math.floor(at / COLS));
	const from = $derived(Math.max(0, row - 2) * COLS);
	const to = $derived(Math.min(list.length, (row + 4) * COLS));
	const shown = $derived(list.slice(from, to));
	const shift = $derived(Math.max(0, row - 1) * STEP_Y);
	const picked = $derived(at >= 0 ? list[at] : null);
	const choices = $derived<(string | null)[]>(picker === 'genre' ? [null, ...genres] : ['added', 'name']);
	const chosen = $derived(Math.max(0, choices.indexOf(picker === 'genre' ? genre : sort)));
	let optAt = $state(0);

	/** Focuses the poster at index i, or the first. */
	export function focusAt(i: number): void {
		at = Math.max(0, Math.min(list.length - 1, i));
		requestAnimationFrame(() => wall && focus(wall.querySelector<HTMLElement>(`[data-index="${at}"]`)));
	}

	/** Back closes the picker first; says whether it did. */
	export function back(): boolean {
		if (!picker) return false;
		close();
		return true;
	}

	// Up from the top row goes to Genre and Sort, which sit closer than the tabs but further left.
	function upToChips(e: KeyboardEvent, i: number) {
		if (e.keyCode !== 38 || i >= COLS) return;
		const chips = box ? box.querySelectorAll<HTMLElement>('.chip') : [];
		const c = chips[i < 2 ? 0 : 1];
		if (!c) return;
		e.preventDefault();
		e.stopPropagation();
		focus(c);
	}

	function focused(i: number) {
		at = i;
		place.at = i;
		warm(list.slice(Math.max(0, i - 2), i + 3).map((t) => t.backdrop));
		onfocus(list[i]);
	}

	function open(which: 'genre' | 'sort', e: Event) {
		chip = e.currentTarget as HTMLElement;
		picker = which;
		requestAnimationFrame(() => panel && focusFirst(panel));
	}

	function close() {
		picker = null;
		const c = chip;
		requestAnimationFrame(() => c && focus(c));
	}

	function choose(v: string | null) {
		if (picker === 'genre') genre = place.genre = v;
		else sort = place.sort = v as Sort;
		place.at = 0;
		at = -1;
		close();
	}
</script>

<div class="grid" bind:this={box}>
	<h1>{section === 'tv' ? 'TV shows' : 'Movies'}</h1>
	<p class="count">
		{list.length === 1 ? '1 title' : list.length + ' titles'}{genre ? ' in ' + genre : ''}
		{#if picked}<span class="pick">· {picked.name} · {dots(picked.year, runtime(picked.runtime), picked.rating)}</span>{/if}
	</p>
	<div class="chips">
		<button class="chip" data-nav data-nav-group="chips" onclick={(e) => open('genre', e)}>Genre: {genre || 'All'}<Icon name="down" size={24} /></button>
		<button class="chip" data-nav data-nav-group="chips" onclick={(e) => open('sort', e)}>Sort: {SORTS[sort]}<Icon name="down" size={24} /></button>
	</div>
	<div class="window">
		{#if list.length === 0}
			<p class="empty muted">Nothing here yet.</p>
		{/if}
		<div class="wall" bind:this={wall} style="transform: translateY({-shift}px)">
			{#each shown as t, k (t.id)}
				{@const i = from + k}
				{@const src = posterUrl(t.poster)}
				<button
					class="tile"
					data-nav
					data-nav-group={'grid:' + section}
					data-index={i}
					style="left: {(i % COLS) * STEP_X}px; top: {Math.floor(i / COLS) * STEP_Y}px"
					onfocus={() => focused(i)}
					onkeydown={(e) => upToChips(e, i)}
					onclick={() => onopen(t)}
					aria-label={t.name}
				>
					<span class="pic">
						{#if src}<img {src} alt="" loading="lazy" />{:else}<span class="noart">{t.name}</span>{/if}
					</span>
					<span class="name">{t.name}</span>
				</button>
			{/each}
		</div>
	</div>
	{#if picker}
		<div class="shade"></div>
		<div class="picker" data-nav-modal bind:this={panel} role="dialog" aria-label={picker === 'genre' ? 'Genre' : 'Sort'}>
			<p class="ptitle">{picker === 'genre' ? 'Genre' : 'Sort'}</p>
			<!-- a long genre list slides so the focused one stays in view -->
			<div class="opts" style="transform: translateY({-Math.max(0, optAt - 9) * 76}px)">
				{#each choices as c, i (c ?? 'all')}
					{@const label = picker === 'genre' ? c || 'All' : SORTS[c as Sort]}
					<button class="opt" class:on={i === chosen} data-nav data-nav-first={i === chosen} onfocus={() => (optAt = i)} onclick={() => choose(c)}><span class="tick">{#if i === chosen}<Icon name="check" size={26} />{/if}</span>{label}</button>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	.grid {
		position: absolute;
		top: 0;
		left: 0;
		width: 1920px;
		height: 1080px;
	}
	h1 {
		position: absolute;
		top: 140px;
		left: 96px;
		margin: 0;
		font-size: 48px;
		font-weight: 700;
		text-shadow: 0 2px 16px rgba(0, 0, 0, 0.6);
	}
	.count {
		position: absolute;
		top: 204px;
		left: 96px;
		margin: 0;
		font-size: 24px;
		color: rgba(255, 255, 255, 0.78);
		white-space: nowrap;
		text-shadow: 0 2px 12px rgba(0, 0, 0, 0.6);
	}
	.pick {
		margin-left: 8px;
		color: #ffffff;
	}
	.chips {
		position: absolute;
		top: 252px;
		left: 96px;
		display: flex;
	}
	.chip {
		height: 56px;
		margin-right: 16px;
		padding: 0 26px;
		border-radius: 28px;
		background: rgba(11, 11, 16, 0.6);
		box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.25);
		font-size: 22px;
		font-weight: 600;
	}
	.chip {
		display: flex;
		align-items: center;
	}
	.chip :global(svg) {
		margin: 0 -6px 0 8px;
	}
	.tick {
		display: inline-flex;
		width: 34px;
		flex: none;
	}
	.chip:focus {
		background: #ffffff;
		color: #111111;
	}
	.window {
		position: absolute;
		top: 330px;
		left: 0;
		width: 1920px;
		height: 750px;
		overflow: hidden;
	}
	.wall {
		position: absolute;
		top: 20px;
		left: 96px;
		transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
		will-change: transform;
	}
	.tile {
		position: absolute;
		width: 180px;
		padding: 0;
		background: transparent;
		text-align: left;
	}
	.pic {
		position: relative;
		display: block;
		width: 180px;
		height: 270px;
		border-radius: 12px;
		overflow: hidden;
		background: #1c1c26;
		transition: transform 0.15s ease;
	}
	/* Drawn once and faded in, like the rows' ring: no animated shadow. */
	.pic::after {
		content: '';
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		border-radius: 12px;
		box-shadow:
			inset 0 0 0 5px #ffffff,
			inset 0 0 0 9px #0b0b10;
		opacity: 0;
		transition: opacity 0.12s ease;
	}
	.tile:focus {
		z-index: 2;
	}
	.tile:focus .pic {
		transform: scale(1.07);
	}
	.tile:focus .pic::after {
		opacity: 1;
	}
	.pic img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.noart {
		display: block;
		padding: 18px 14px;
		font-size: 20px;
	}
	.name {
		display: block;
		margin-top: 12px;
		font-size: 19px;
		font-weight: 500;
		color: rgba(255, 255, 255, 0.78);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.tile:focus .name {
		transform: translateY(6px);
		color: #ffffff;
		font-weight: 700;
	}
	.empty {
		margin: 30px 96px;
	}
	.shade {
		position: absolute;
		top: 0;
		left: 0;
		width: 1920px;
		height: 1080px;
		background: rgba(0, 0, 0, 0.5);
		z-index: 30;
	}
	.picker {
		z-index: 31;
		position: absolute;
		top: 0;
		right: 0;
		width: 560px;
		height: 1080px;
		box-sizing: border-box;
		padding: 72px 48px;
		background: #15151d;
		box-shadow: -30px 0 90px rgba(0, 0, 0, 0.6);
		overflow: hidden;
	}
	.ptitle {
		margin: 0 0 28px;
		font-size: 30px;
		font-weight: 700;
	}
	.opts {
		transition: transform 0.2s ease;
	}
	.opt {
		display: flex;
		align-items: center;
		width: 100%;
		height: 68px;
		margin-bottom: 8px;
		padding: 0 26px;
		box-sizing: border-box;
		border-radius: 16px;
		background: rgba(255, 255, 255, 0.06);
		font-size: 25px;
		font-weight: 600;
		text-align: left;
	}
	.opt.on {
		background: rgba(255, 255, 255, 0.16);
	}
	.opt:focus {
		background: #ffffff;
		color: #111111;
	}
</style>
