<script lang="ts">
	// TV or Movies: the focused title's art and words at the top, rows below,
	// and the switcher (Home, TV, Movies, Explore) with Search and Account
	// along the top. Opens by growing out of its tile on Home and closes by
	// shrinking back into it; only transform and opacity move, which the TV
	// draws smoothly.
	import { onMount } from 'svelte';
	import { sectionRows, type Section, type Title } from '../lib/library.ts';
	import { dots, runtime } from '../lib/format.ts';
	import Icon from '../player/Icon.svelte';
	import RowView from '../screens/Row.svelte';
	import Backdrop from './Backdrop.svelte';
	import TopButtons from './TopButtons.svelte';

	export type Place = { row: number; at: Record<string, number> };
	export type Go = 'home' | 'tv' | 'movies' | 'explore';

	let {
		section,
		titles,
		place,
		anim,
		tile,
		onswitch,
		onsearch,
		onaccount,
		onopen
	}: {
		section: Section;
		titles: Title[];
		place: Place;
		anim: '' | 'opening' | 'closing' | 'swap';
		tile: number;
		onswitch: (to: Go) => void;
		onsearch: () => void;
		onaccount: () => void;
		onopen: (t: Title) => void;
	} = $props();

	const NAME: Record<Section, string> = { tv: 'TV', movies: 'Movies' };
	const ROW_H = 440;

	const rows = $derived(sectionRows(titles, section));
	let rowAt = $state(0);
	let hero = $state<Title | null>(null);
	let views: RowView[] = $state([]);

	// Where the tile sits on Home, for growing out of it and shrinking back.
	const vars = $derived(`--tx: ${96 + tile * 588}px; --ty: 282px; --sx: ${552 / 1920}; --sy: ${264 / 1080}`);
	const shift = $derived(rowAt === 0 ? 0 : -(rowAt * ROW_H) - 330);

	onMount(() => {
		const r = Math.min(place.row, Math.max(0, rows.length - 1));
		const row = rows[r];
		if (!row) return;
		rowAt = r;
		hero = row.titles[Math.min(place.at[row.id] ?? 0, row.titles.length - 1)] ?? null;
		requestAnimationFrame(() => views[r]?.focusAt(place.at[row.id] ?? 0));
	});

	function focused(i: number, t: Title) {
		rowAt = i;
		place.row = i;
		place.at[rows[i].id] = rows[i].titles.indexOf(t);
		hero = t;
	}

	const switcher: { go: Go; label: string }[] = [
		{ go: 'home', label: 'Home' },
		{ go: 'tv', label: 'TV' },
		{ go: 'movies', label: 'Movies' },
		{ go: 'explore', label: 'Explore' }
	];
</script>

<div class="sect {anim}" style={vars} data-nav-modal>
	<div class="ground"></div>
	<div class="content">
		<Backdrop src={hero ? hero.backdrop : null} dim={rowAt > 0} />
		<div class="hero" class:gone={rowAt > 0}>
			<p class="kicker">{NAME[section]}</p>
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
		<div class="scrim" class:on={rowAt > 0}></div>
		<div class="rows">
			{#if rows.length === 0}
				<p class="note">Nothing here plays on this TV yet.</p>
			{/if}
			<div class="stack" style="transform: translateY({shift}px)">
				{#each rows as row, i (row.id)}
					<div class="slot" class:above={i < rowAt}>
						<RowView bind:this={views[i]} {row} onfocus={(t) => focused(i, t)} {onopen} />
					</div>
				{/each}
			</div>
		</div>
		<nav class="switcher" aria-label="Sections">
			{#each switcher as s (s.go)}
				<button class="sw" class:here={s.go === section} data-nav data-nav-group="switcher" onclick={() => onswitch(s.go)}>
					{#if s.go === 'home'}<Icon name="home" size={28} />{/if}<span>{s.label}</span>
				</button>
			{/each}
		</nav>
		<div class="right"><TopButtons {onsearch} {onaccount} /></div>
	</div>
</div>

<style>
	.sect {
		position: absolute;
		top: 0;
		left: 0;
		width: 1920px;
		height: 1080px;
		overflow: hidden;
		transform-origin: 0 0;
	}
	.sect.opening {
		animation: grow 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	.sect.closing {
		animation: shrink 0.42s cubic-bezier(0.4, 0, 0.2, 1) both;
	}
	.ground,
	.content {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
	}
	.ground {
		background: #14141c;
	}
	.sect.opening .content {
		animation: show 0.3s ease 0.3s both;
	}
	.sect.closing .content {
		animation: hide 0.12s ease both;
	}
	.sect.swap .content {
		animation: show 0.3s ease both;
	}
	@keyframes grow {
		from {
			transform: translate(var(--tx), var(--ty)) scale(var(--sx), var(--sy));
			border-radius: 24px;
		}
		to {
			transform: none;
			border-radius: 0;
		}
	}
	@keyframes shrink {
		from {
			transform: none;
			border-radius: 0;
		}
		to {
			transform: translate(var(--tx), var(--ty)) scale(var(--sx), var(--sy));
			border-radius: 24px;
		}
	}
	@keyframes show {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	@keyframes hide {
		from {
			opacity: 1;
		}
		to {
			opacity: 0;
		}
	}
	.hero {
		position: absolute;
		top: 150px;
		left: 96px;
		width: 900px;
		transition: opacity 0.25s ease;
	}
	.hero.gone {
		opacity: 0;
	}
	.kicker {
		margin: 0 0 12px;
		font-size: 22px;
		font-weight: 700;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: rgba(255, 255, 255, 0.62);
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
	}
	.overview {
		margin: 0;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: 27px;
		color: rgba(244, 244, 246, 0.86);
	}
	.scrim {
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: #0b0b10;
		opacity: 0;
		transition: opacity 0.3s ease;
	}
	.scrim.on {
		opacity: 0.9;
	}
	.rows {
		position: absolute;
		top: 500px;
		left: 0;
		right: 0;
		height: 1080px;
	}
	.stack {
		transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.slot {
		transition: opacity 0.2s ease;
	}
	.slot.above {
		opacity: 0;
	}
	.note {
		margin: 0 96px;
	}
	.switcher {
		position: absolute;
		top: 34px;
		left: 96px;
		display: flex;
		padding: 6px;
		border-radius: 40px;
		background: rgba(11, 11, 16, 0.75);
	}
	.sw {
		height: 62px;
		padding: 0 26px 0 22px;
		margin-right: 8px;
		border-radius: 31px;
		display: flex;
		align-items: center;
		font-size: 24px;
		font-weight: 600;
		color: rgba(255, 255, 255, 0.72);
	}
	.sw:last-child {
		margin-right: 0;
	}
	.sw :global(svg) {
		margin-right: 10px;
	}
	.sw.here {
		background: rgba(255, 255, 255, 0.18);
		color: #ffffff;
	}
	.sw:focus {
		background: #ffffff;
		color: #111111;
		box-shadow:
			0 0 0 4px #0b0b10,
			0 0 0 9px #ffffff;
	}
	.right {
		position: absolute;
		top: 40px;
		right: 96px;
	}
</style>
