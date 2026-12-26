<!-- The kinds bar of Explore, New & Popular and Search: one pill holding the kinds (All, Movies, TV shows, Music...) and,
after a thin divider, the page's Filters button. The pages used to style it each their own way, so it drifted: the
search bar's kinds shrank inside a full-size pill when the top bar hid, and phones got different sizes per page. Here the
pill moves as one piece (floating and smaller once scrolled past, or when the top bar hides), and a Filters button that
does not apply to the kind picked stays in place, faded, so the bar never changes width. The page keeps the wrapper
that pins it (data-pin-pills, and .stuck once it floats). -->
<script lang="ts" generics="T extends string">
	import type { Snippet } from 'svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import type { IconName } from '#lib/ui/Icon.svelte';

	let {
		options,
		value,
		label,
		testid,
		announce,
		onchange,
		filter,
		filterOff = false
	}: {
		options: { value: T; label: string; icon?: IconName; disabled?: boolean }[];
		value: T;
		label: string;
		testid?: string;
		announce?: (label: string) => string;
		onchange?: (v: T) => void;
		/** The page's Filters button, after the kinds. */
		filter?: Snippet;
		/** The filters do not apply to the kind picked: the button stays, faded and out of reach. */
		filterOff?: boolean;
	} = $props();
</script>

<div class="kind-bar" class:kinds={options.length > 1} class:many={options.length >= 5}>
	{#if options.length > 1}<SegmentedControl {options} {value} fit {label} {testid} {announce} {onchange} />{/if}
	{#if filter}<div class="filter-seg" class:off={filterOff} inert={filterOff} data-testid="kind-bar-filters">{@render filter()}</div>{/if}
</div>

<style>
	.kind-bar { pointer-events: auto; display: flex; align-items: stretch; flex: 0 1 auto; min-width: 0; max-width: 100%; background: var(--surface-2); border-radius: var(--r-btn); transform-origin: top center; transition: transform var(--bar-glide), box-shadow var(--bar-glide), background-color var(--bar-glide); }
	/* The kinds are part of the pill: never their own fill, glass or scale. */
	.kind-bar :global(.ui-seg) { flex: 1 1 auto; min-width: 0; overflow: auto hidden; scrollbar-width: none; background: transparent !important; box-shadow: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; transform: none !important; }
	.kind-bar :global(.ui-seg::-webkit-scrollbar) { display: none; }
	/* Floating (scrolled past its place, or the top bar hidden): the whole pill, a touch smaller, in glass. */
	:global(.stuck) > .kind-bar, :global(html.bar-hidden [data-pin-pills]) > .kind-bar { transform: scale(0.9); background: color-mix(in srgb, var(--surface-2) 70%, transparent); -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px); box-shadow: 0 10px 30px color-mix(in srgb, var(--shade, #000) 28%, transparent), 0 0 0 0.5px color-mix(in srgb, var(--text) 14%, transparent); --seg-hit: 49px; }
	:global(html[data-look='minimal']) :global(.stuck) > .kind-bar, :global(html[data-look='minimal'].bar-hidden [data-pin-pills]) > .kind-bar { background: var(--surface-2); -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: 0 0 0 0.5px color-mix(in srgb, var(--text) 14%, transparent); }
	.filter-seg { position: relative; display: flex; align-items: center; flex: none; padding: 3px; }
	.kinds .filter-seg { padding-inline: 6px 3px; margin-inline-start: 2px; }
	.kinds .filter-seg::before { content: ''; position: absolute; inset-inline-start: 0; top: 50%; width: 1px; height: 18px; transform: translateY(-50%); background: color-mix(in srgb, var(--text) 18%, transparent); }
	.filter-seg.off > :global(*) { opacity: var(--disabled-opacity, 0.4); }
	/* Phones: the pill fills the row and stays full size when it floats, a comfortable tap. */
	@media (max-width: 767px) {
		.kind-bar { flex: 1 1 auto; }
		:global(.stuck) > .kind-bar, :global(html.bar-hidden [data-pin-pills]) > .kind-bar { transform: none; }
		.kind-bar :global(.ui-seg) { width: 100%; }
		.kind-bar :global(.ui-seg button) { padding: 4px 8px; }
	}
	/* Narrow phones: smaller words, and the glyphs step aside so no name is cut. */
	@media (max-width: 479px) {
		.kind-bar :global(.ui-seg button) { padding: 4px 6px; font-size: 13px; }
		.many :global(.ui-seg button) { padding: 4px 5px; }
		.kind-bar :global(.ui-seg button svg) { display: none; }
	}
	@media (max-width: 379px) { .many :global(.ui-seg button) { padding: 4px 3px; font-size: 12px; } }
	/* The narrowest phones: the glyphs alone, each named for screen readers. */
	@media (max-width: 359px) {
		.kind-bar :global(.ui-seg button svg) { display: inline-block; }
		.kind-bar :global(.ui-seg button span) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
	}
	@media (prefers-reduced-motion: reduce) { .kind-bar, .kind-bar :global(.ui-seg .thumb) { transition: none; } }
</style>
