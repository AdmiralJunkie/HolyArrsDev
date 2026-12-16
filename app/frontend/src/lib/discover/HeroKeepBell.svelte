<!-- HolyArrsDev: the title page hero's kept bell (green when kept up to date, half when partly). It starts a second line
of the hero's buttons, Following and the trailer after it (hero-line-break.ts). A manager switches a movie's keep here;
otherwise (a show, or someone who can't manage) it opens the Library tab, where a show's seasons and episodes are kept.
After it, the clean-up Keep shield (CleanupKeepButton, in place of the Leaving badge's tick box). Its own file for
TitlePage.svelte's 800-line cap; it draws no wrapper, so the line break is a sibling of the buttons. -->
<script lang="ts">
	import ActionButton from '#lib/ui/ActionButton.svelte';
	import { CleanupKeepButton, KeepBell, keepLook, keepWords } from '#lib/mediafiles/index.ts';
	import type { OwnedTitle } from './title-owned.svelte.ts';
	import { lineBreak } from './hero-line-break.ts';

	let { own, kind }: { own: OwnedTitle; kind: string } = $props();

	const owned = $derived(own.owned);
	const look = $derived(owned ? keepLook(owned) : 'off');
	const flip = $derived(kind === 'movie' && own.manage);
</script>

{#if owned && (kind === 'movie' || kind === 'show')}
	<span class="hero-break" aria-hidden="true" use:lineBreak></span>
	<ActionButton icon="bell" label={keepWords(owned)} tipAt="above-start" busy={own.busyAction === 'keep'} onclick={() => (flip ? own.ownRun('keep') : own.setTab('library'))} data-testid="hero-keep">
		{#snippet glyph()}<span class="hero-keep {look}"><KeepBell {look} size={20} bare /></span>{/snippet}
	</ActionButton>
	<CleanupKeepButton titleId={owned.id} />
{/if}

<style>
	/* A line break in the hero's buttons; what follows it rises by one gap, since the empty line adds a second. */
	.hero-break { flex-basis: 100%; height: 0; }
	.hero-break:global(.off) { display: none; }
	.hero-break:not(:global(.off)) ~ :global(*) { margin-top: calc(-1 * clamp(10px, .6vw, 14px)); }
	.hero-keep { display: grid; place-items: center; }
	.hero-keep.on, .hero-keep.part { color: #5fd38d; }
</style>
