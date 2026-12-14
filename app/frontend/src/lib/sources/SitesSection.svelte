<script lang="ts">
	// Every built-in site, the added ones marked: one press adds a site, and one that asks for an account opens the add form with it filled in.
	import { onMount, tick } from 'svelte';
	import Button from '../ui/Button.svelte';
	import EmptyState from '../ui/EmptyState.svelte';
	import LoadError from '../ui/LoadError.svelte';
	import SegmentedControl from '../ui/SegmentedControl.svelte';
	import { SkSettings } from '../ui/sk/index.ts';
	import { api } from '../core/api.ts';
	import { t } from '../core/i18n/i18n.svelte.ts';
	import { to } from '../core/paths.ts';
	import { plainMessage } from '../core/settings.ts';
	import { addSite, siteFacts } from './add-site.ts';
	import { allSites, siteFits, siteTaken, type SiteFilter } from './api.ts';
	import type { SourceView } from './types.ts';

	let { term = '', count = $bindable({ shown: 0, total: 0 }) }: { term?: string; count?: { shown: number; total: number } } = $props();

	// null until the Sources are read, so an added site never shows Add first.
	let have = $state<SourceView[] | null>(null);
	let error = $state('');
	let adding = $state('');
	let filter = $state<SiteFilter>('all');
	let list = $state<HTMLElement>();
	const sites = allSites();
	const words = $derived(term.trim().toLocaleLowerCase());
	const shown = $derived(sites.filter((s) => siteFits(s, filter) && (!words || s.name.toLocaleLowerCase().includes(words) || s.url.toLowerCase().includes(words))));
	const filters = $derived<{ value: SiteFilter; label: string }[]>([
		{ value: 'all', label: t('sources.suggest.all') },
		{ value: 'movie', label: t('settings.sources.movies') },
		{ value: 'tv', label: t('settings.sources.tvShows') },
		{ value: 'music', label: t('settings.sources.music') },
		{ value: 'anime', label: t('sources.suggest.anime') }
	]);
	$effect(() => {
		count = { shown: shown.length, total: sites.length };
	});

	async function load() {
		try {
			have = (await api.get<{ sources: SourceView[] }>('/sources')).sources;
			error = '';
		} catch (err) {
			error = plainMessage(err);
		}
	}
	onMount(load);

	async function add(id: string) {
		if (adding) return;
		adding = id;
		const saved = await addSite(id);
		if (saved) have = [...(have ?? []), saved];
		adding = '';
		// The pressed button is replaced; focus stays on the same site.
		await tick();
		list?.querySelector<HTMLElement>(`[data-site="${id}"] :is(a, button)`)?.focus();
	}
</script>

{#if have}
	<div class="filter"><SegmentedControl size="sm" wrap options={filters} bind:value={filter} label={t('sources.suggest.filter')} testid="site-filter" /></div>
	{#if shown.length}
		<ul class="sites" bind:this={list} data-testid="sites-list">
			{#each shown as s (s.id)}
				{@const mine = siteTaken(s, have)}
				<li data-testid="site-row" data-site={s.id}>
					<span class="nm"><b dir="auto">{s.name}</b><small>{siteFacts(s)}</small></span>
					{#if mine}
						<Button size="sm" variant="plain" icon="check" href={to(`/settings/sources/${mine.id}`)} aria-label="{s.name}: {t('migrate.added')}">{t('migrate.added')}</Button>
					{:else if s.key}
						<Button size="sm" icon="plus" href={to(`/settings/sources?add=${s.id}`)} aria-label="{t('plugins.add')} {s.name}">{t('plugins.add')}</Button>
					{:else}
						<Button size="sm" icon="plus" busy={adding === s.id} disabled={!!adding && adding !== s.id} onclick={() => add(s.id)} aria-label="{t('plugins.add')} {s.name}">{t('plugins.add')}</Button>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<EmptyState icon="search" title={t('discover.catalog.nothingMatches')} />
	{/if}
{:else if error}
	<LoadError hasData={false} message={error} onretry={load} />
{:else}
	<SkSettings rows={2} />
{/if}

<style>
	.filter { margin-block-end: var(--s-4); }
	.sites { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr)); gap: var(--s-2); margin: 0; padding: 0; list-style: none; }
	li { display: flex; align-items: center; gap: var(--s-3); min-width: 0; min-height: 60px; padding: 8px 10px 8px 14px; border-radius: var(--r-btn); background: var(--surface-1); box-shadow: 0 0 0 1px var(--line); }
	.nm { flex: 1; min-width: 0; display: grid; gap: 2px; }
	b { font-size: 15px; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
	small { color: var(--text-muted); font: var(--t-footnote); overflow-wrap: anywhere; }
	li :global(.ui-btn) { flex: none; }
</style>
