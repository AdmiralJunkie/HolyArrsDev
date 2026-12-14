<!-- Add-ons › Languages: every language HolyArrs can be read in, each with its own Install or Remove. -->
<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { pluginScope } from '#lib/core/search-field.svelte.ts';
	import { session } from '#lib/core/session.svelte.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { LanguagesSection } from '#lib/plugins/index.ts';
	import AddOnsTabs from '../AddOnsTabs.svelte';
	import AddOnFind from '../AddOnFind.svelte';
	import '../../(frame)/settings-content.css';

	let count = $state({ shown: 0, total: 0 });
</script>

<svelte:head><title>{t('plugins.languages')} · {t('plugins.title')} · HolyArrs</title></svelte:head>
<h1 class="sr-only">{t('plugins.title')}</h1>
{#if session.s.role === 'owner'}
	<AddOnsTabs />
	<div data-testid="addons-languages">
		<AddOnFind shown={count.shown} total={count.total} testid="languages-find" />
		<LanguagesSection term={pluginScope.term} bind:count />
	</div>
{:else}
	<EmptyState icon="shield" title={t('plugins.title')} text={t('plugins.ownerOnly')} />
{/if}
