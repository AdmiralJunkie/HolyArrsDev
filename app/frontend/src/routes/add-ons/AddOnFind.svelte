<!-- The search of an add-ons tab: the app's top search box filters the tab; on phones, where that bar is hidden, this box edits the same words. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { pluginScope } from '#lib/core/search-field.svelte.ts';
	import { DlFind } from '#lib/downloads/index.ts';

	let { shown, total, testid }: { shown: number; total: number; testid: string } = $props();

	onMount(() => {
		pluginScope.on = true;
		pluginScope.term = '';
		pluginScope.placeholder = t('frame.layout.search');
		return () => {
			pluginScope.on = false;
			pluginScope.term = '';
			pluginScope.placeholder = '';
		};
	});
</script>

<div class="find"><DlFind bind:term={pluginScope.term} {shown} {total} searchKey="" placeholder={t('frame.layout.search')} {testid} /></div>

<style>
	.find { display: flex; margin-block-end: var(--s-3); }
	@media (min-width: 768px) { .find { display: none; } }
</style>
