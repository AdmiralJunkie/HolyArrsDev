<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { KindBar, SearchFiltersButton } from '#lib/discover/index.ts';
	import { partsNow } from '#lib/mediafiles/index.ts';
	import type SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import type { ComponentProps } from 'svelte';

	type Filters = ComponentProps<typeof SearchFiltersButton>;
	// hasFilters: the search has filters for some kinds; filtersApply: for the kind picked. Filters stays in the bar for
	// every kind, faded where it does not apply, so picking People or Music never changes the bar's width.
	let { options, scope, onscope, hasFilters = true, filtersApply, filters, onfilters }: { options: ComponentProps<typeof SegmentedControl>['options']; scope: Filters['kind']; onscope: (s: any) => void; hasFilters?: boolean; filtersApply: boolean; filters: Filters['value']; onfilters: (f: any) => void } = $props();
	const withFilters = $derived(hasFilters || filtersApply);
</script>

{#if options.length > 2 || filtersApply}
<div class="types" class:wait={!partsNow.answer && !partsNow.failed} data-pin-pills>
	{#if withFilters}
		<KindBar options={options.length > 2 ? options : []} value={scope} label={t('discover.search.lookIn')} testid="search-scope" onchange={onscope} filterOff={!filtersApply}>
			{#snippet filter()}<SearchFiltersButton value={filters} kind={scope} onchange={onfilters} />{/snippet}
		</KindBar>
	{:else}
		<KindBar {options} value={scope} label={t('discover.search.lookIn')} testid="search-scope" onchange={onscope} />
	{/if}
</div>
{/if}

<style>
	/* Pinned under the top bar like Explore's and New & Popular's; the pill itself is the shared KindBar. */
	.types { display: flex; justify-content: center; align-items: center; flex-wrap: wrap; pointer-events: none; }
	/* The tabs depend on which parts are on: nothing shows until that is known, so the bar appears once, whole. */
	.types.wait { visibility: hidden; }
	@media (max-width: 767px) { .types { max-width: 100%; top: calc(8px + 48px + var(--s-2)); } }
</style>
