<script lang="ts">
	// Home, TV, Movies and Explore along the top. Resting on one changes the
	// page (Home does the waiting and the fade).
	import Icon from '../player/Icon.svelte';

	export type Tab = 'home' | 'tv' | 'movies' | 'explore';

	let { tab, onrest, onpick }: { tab: Tab; onrest: (t: Tab) => void; onpick: (t: Tab) => void } = $props();

	const TABS: { id: Tab; label: string }[] = [
		{ id: 'home', label: 'Home' },
		{ id: 'tv', label: 'TV' },
		{ id: 'movies', label: 'Movies' },
		{ id: 'explore', label: 'Explore' }
	];
</script>

<nav class="tabs" aria-label="Sections">
	{#each TABS as t (t.id)}
		<button class="tab" class:here={t.id === tab} data-nav data-nav-group="tabs" data-tab={t.id} onfocus={() => onrest(t.id)} onclick={() => onpick(t.id)}>
			{#if t.id === 'home'}<Icon name="home" size={28} />{/if}<span>{t.label}</span>
		</button>
	{/each}
</nav>

<style>
	.tabs {
		display: flex;
		padding: 6px;
		border-radius: 40px;
		background: rgba(11, 11, 16, 0.6);
	}
	.tab {
		height: 62px;
		padding: 0 26px 0 22px;
		margin-right: 8px;
		border-radius: 31px;
		display: flex;
		align-items: center;
		font-size: 24px;
		font-weight: 600;
		color: rgba(255, 255, 255, 0.75);
		background: transparent;
	}
	.tab:last-child {
		margin-right: 0;
	}
	.tab :global(svg) {
		margin-right: 10px;
	}
	.tab.here {
		background: rgba(255, 255, 255, 0.2);
		color: #ffffff;
	}
	.tab:focus {
		background: #ffffff;
		color: #111111;
	}
</style>
