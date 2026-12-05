<script lang="ts">
	// HolyArrsDev: Settings > Metadata > Skip times. The owner's TheIntroDB key, which the player uses for an
	// episode's intro, recap and credits when Jellyfin has no markers for it. Greyed out while metadata lookups are
	// off (TheIntroDB is off with them) and while no Jellyfin, Plex or Emby server is connected. The key is saved
	// here, on its own, and never sent back: the page only learns that one is saved.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { api } from '#lib/core/api.ts';
	import { plainMessage as message } from '#lib/core/settings.ts';
	import { toasts } from '#lib/core/toasts.svelte.ts';
	import Button from '#lib/ui/Button.svelte';
	import SettingsCard from '#lib/ui/SettingsCard.svelte';
	import { testWords } from '#lib/metadata/index.ts';

	type Answer = { key: boolean; servers: boolean; metadata_off: boolean };

	// mode: the metadata mode the page shows (it changes without a reload).
	let { mode }: { mode: string } = $props();

	let answer = $state<Answer | null>(null);
	let value = $state('');
	let saving = $state(false);
	let test = $state<{ ok: boolean; text: string; busy: boolean } | null>(null);

	const off = $derived(mode === 'off');
	const blocked = $derived(!answer || off || !answer.servers);
	const why = $derived(off ? t('mediaservers.skipTimes.offMetadata') : answer && !answer.servers ? t('mediaservers.skipTimes.noServer') : '');

	async function load() {
		try {
			answer = await api.get<Answer>('/settings/skip-times');
		} catch {
			answer = null;
		}
	}
	$effect(() => {
		void mode;
		void load();
	});

	async function save(key: string) {
		saving = true;
		try {
			answer = await api.put<Answer>('/settings/skip-times', { key });
			value = '';
			test = null;
			toasts.push(t(key ? 'mediaservers.skipTimes.saved' : 'mediaservers.skipTimes.removed'), 'ok');
		} catch (e) {
			toasts.push(t('mediaservers.skipTimes.couldntSave'), 'fail', { body: message(e) });
		} finally {
			saving = false;
		}
	}

	async function check() {
		test = { ok: false, text: '', busy: true };
		try {
			const r = await api.post<{ ok: boolean; message: string; code?: string }>('/settings/skip-times/test', { value });
			test = { ok: r.ok, text: testWords(r.message, r.code), busy: false };
		} catch (e) {
			test = { ok: false, text: message(e), busy: false };
		}
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (value.trim()) void save(value.trim());
	}
</script>

<SettingsCard id="metadata-skip-times" title={t('mediaservers.skipTimes.title')} description={t('mediaservers.skipTimes.desc')}>
	<form class="skip-form" class:blocked onsubmit={submit} aria-label={t('mediaservers.skipTimes.title')} data-testid="skip-times">
		<div class="srow keyrow">
			<div class="txt">
				<label class="label" for="skip-times-key">{t('mediaservers.skipTimes.key')}</label>
				<span id="skip-times-hint" class="hint">{why || (answer?.key ? t('mediaservers.skipTimes.keySaved') : t('mediaservers.skipTimes.keyHint'))}{#if !why} <a class="get-key" href="https://theintrodb.org" target="_blank" rel="noopener noreferrer">{t('mediaservers.skipTimes.getKey')}</a>{/if}</span>
			</div>
			<div class="ctl">
				<input id="skip-times-key" class="input mono" type="password" bind:value autocomplete="new-password" spellcheck="false" placeholder={answer?.key ? '••••••••' : ''} disabled={blocked} aria-describedby="skip-times-hint" data-testid="skip-times-key" />
				<Button type="button" variant="secondary" onclick={check} disabled={blocked || test?.busy || (!value && !answer?.key)} aria-busy={test?.busy}>{t('mediaservers.skipTimes.test')}</Button>
			</div>
			{#if test && !test.busy}
				<div class="below"><span class="st" class:fail={!test.ok} role="status"><i></i>{test.text}</span></div>
			{/if}
		</div>
		<div class="acts">
			{#if answer?.key}<Button type="button" variant="secondary" onclick={() => save('')} disabled={saving} data-testid="skip-times-remove">{t('mediaservers.skipTimes.remove')}</Button>{/if}
			<Button type="submit" disabled={blocked || saving || !value.trim()} aria-busy={saving} data-testid="skip-times-save">{t('mediaservers.skipTimes.save')}</Button>
		</div>
	</form>
</SettingsCard>

<style>
	.blocked .srow { opacity: 0.55; }
	.acts { display: flex; justify-content: flex-end; gap: var(--s-3); padding: var(--s-3) 0 var(--s-2); box-shadow: inset 0 1px 0 var(--line); }
	.get-key { color: var(--text); text-decoration: underline; text-underline-offset: 2px; white-space: nowrap; }
	.st { display: inline-flex; align-items: center; gap: 6px; color: var(--text-muted); font: 500 13px/1.3 var(--font-ui); min-width: 0; }
	.st i { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 18%, transparent); }
	.st.fail i { background: var(--fail); box-shadow: 0 0 0 3px color-mix(in srgb, var(--fail) 22%, transparent); }
	@media (max-width: 700px) {
		.srow.keyrow { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
		.srow.keyrow > .ctl { justify-self: stretch; }
		.srow.keyrow > .ctl > .input { flex: 1; width: auto; }
	}
</style>
