<!-- The Languages tab of Add-ons: every language with its own Install or Remove. Any number
     of packs can be installed or removed at any time, and installed ones show in the language picker. -->
<script lang="ts">
	import { t, type Locale } from '#lib/core/i18n/i18n.svelte.ts';
	import { listLanguages, installLanguage, removeLanguage, packs, type LanguageRow } from '#lib/core/i18n/language-packs.svelte.ts';
	import { session } from '#lib/core/session.svelte.ts';
	import { toasts } from '#lib/core/toasts.svelte.ts';
	import { api, message } from '#lib/core/api.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import LoadError from '#lib/ui/LoadError.svelte';
	import { SkSettings } from '#lib/ui/sk/index.ts';
	import { onMount, tick } from 'svelte';
	import { topLanguages } from '#lib/accounts/index.ts';
	import AddOnHub from './AddOnHub.svelte';
	import { englishName, languageAction, matchLanguage, ownName, sortLanguageRows } from './languages.ts';


	let rows = $state<LanguageRow[]>([]);
	let loaded = $state(false);
	let error = $state('');
	let removing = $state<Locale | null>(null);
	const owner = $derived(session.s.role === 'owner');
	// The order is set when the page opens, so a card doesn't jump away from the button just pressed.
	let order = $state<Locale[]>([]);
	const byCode = $derived(new Map(rows.map((r) => [r.code, r])));
	const sizeOf = (r: LanguageRow) => (r.size ? t('plugins.languageSize', { n: Math.max(1, Math.round(r.size / 1024)) }) : '');
	const stateOf = (r: LanguageRow) => t(r.state === 'built_in' ? 'plugins.languageBuiltIn' : r.state === 'installed' ? 'plugins.languageInstalled' : r.state === 'failed' ? 'plugins.languageFailed' : 'plugins.stateNotInstalled');
	const items = $derived(
		order
			.map((c) => byCode.get(c))
			.filter((r): r is LanguageRow => !!r)
			.map((r) => ({ key: r.code, name: ownName(r.code), about: englishName(r.code), mark: r.code.split('-')[0].toUpperCase(), group: stateOf(r), fact: sizeOf(r), installed: r.state === 'built_in' || r.state === 'installed', lang: r.code, row: r }))
	);
	// The row's button is swapped (Install <-> Remove) when its state changes; put focus back on the new one.
	// Busy buttons stay focusable (aria-disabled), so focus never falls to the page meanwhile.
	async function refocus(code: Locale) {
		await tick();
		languageAction(document, code)?.focus();
	}

	async function load() {
		try {
			rows = (await listLanguages()).languages;
			error = '';
		} catch (err) {
			error = message(err);
		}
		if (!order.length) {
			// Installed first, then the most used, then the rest.
			const has = (r: LanguageRow) => r.state === 'built_in' || r.state === 'installed';
			const rank = (r: LanguageRow) => (has(r) ? 0 : topLanguages.includes(r.code) ? 1 : 2);
			order = sortLanguageRows(rows).sort((a, b) => rank(a) - rank(b)).map((r) => r.code);
		}
		loaded = true;
	}
	async function add(code: Locale) {
		if (packs.busy === code || rows.find((r) => r.code === code)?.state === 'installing') return;
		if (!(await installLanguage(code))) toasts.push(t('accounts.language.failed'), 'fail');
		await load();
		await refocus(code);
	}
	async function drop(code: Locale) {
		if (removing === code) return;
		removing = code;
		try {
			await removeLanguage(code);
		} catch (err) {
			toasts.push(t('plugins.languageRemoveFailed'), 'fail', { body: message(err) });
		} finally {
			removing = null;
		}
		await load();
		await refocus(code);
	}
	// The owner's Refresh fetches the signed lists now, as on Plugins.
	async function refresh() {
		const before = JSON.stringify(rows);
		try {
			if (owner) await api.post('/plugins/refresh');
			await load();
			if (error) throw new Error(error);
			const changed = JSON.stringify(rows) !== before;
			toasts.push(t(changed ? 'plugins.listUpdated' : 'plugins.listSame'), changed ? 'ok' : 'info');
		} catch {
			toasts.push(t('plugins.refreshFailed'), 'fail');
		}
	}
	onMount(load);
</script>

{#snippet action(i: (typeof items)[number])}
	{@const r = i.row}
	{@const wait = packs.busy === r.code || r.state === 'installing'}
	{#if r.state === 'built_in'}<span class="get step"><Icon name="check" size={14} />{t('plugins.languageBuiltIn')}</span>
	{:else if r.state === 'installed'}{#if owner}<button type="button" class="get" aria-label={t('plugins.removeName', { name: i.name })} aria-disabled={removing === r.code} onclick={() => drop(r.code)} data-testid="language-remove">{#if removing === r.code}<span class="spin" aria-hidden="true"></span>{:else}<Icon name="x" size={14} />{/if}{t('plugins.remove')}</button>{/if}
	{:else}<button type="button" class="get" aria-label={r.state === 'failed' ? t('accounts.language.retry') : t('plugins.installName', { name: i.name })} aria-disabled={wait} onclick={() => add(r.code)} data-testid="language-install">{#if wait}<span class="spin" aria-hidden="true"></span>{:else}<Icon name={r.state === 'failed' ? 'refresh' : 'plus'} size={14} />{/if}{t(r.state === 'failed' ? 'accounts.language.retry' : 'plugins.install')}</button>{/if}
{/snippet}

{#if !loaded}
	<SkSettings rows={2} />
{:else if !rows.length}
	<LoadError hasData={false} message={error} onretry={load} />
{:else}
	<AddOnHub
		{items}
		{action}
		chips={[{ id: 'top', label: t('accounts.language.top') }]}
		fits={(i) => topLanguages.includes(i.key)}
		match={(i, term) => matchLanguage(i.key, term)}
		firstSort={t('accounts.language.top')}
		groupLabel={t('downloads.fact.status')}
		factLabel={t('downloads.fact.size')}
		search={t('plugins.searchLanguages')}
		rowid="language-row"
		testid="languages"
		onrefresh={refresh}
	/>
{/if}
