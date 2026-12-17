<!-- HolyArrsDev: the title page's clean-up Keep, a round hero button beside the kept bell (it replaced the "Keep: no
clean-up rule picks this title" tick box under the hero). Kept (no clean-up rule picks the title): a filled green shield
with the tick cut out (one evenodd path, no mask: masks left repaint ghosts in Chromium). Not kept (clean-up rules may
pick it): the empty shield in soft white with a clock. For owners and admins (the people who could tick it). -->
<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import { session } from '#lib/core/session.svelte.ts';
	import ActionButton from '#lib/ui/ActionButton.svelte';
	import { cleanupKeep, loadCleanupKeep, setCleanupKeep } from '#lib/ui/title-keep.svelte.ts';

	let { titleId }: { titleId: number } = $props();

	const canKeep = $derived(session.can('users'));
	$effect(() => {
		if (canKeep) loadCleanupKeep(titleId);
	});
	const info = $derived(cleanupKeep.id === titleId ? cleanupKeep.info : null);
	const kept = $derived(!!info?.keep);
</script>

{#if canKeep && info}
	<ActionButton icon="trash" label={t(kept ? 'mediafiles.cleanup.heroKept' : 'mediafiles.cleanup.heroOpen')} tipAt="above-start" busy={cleanupKeep.busy} onclick={() => setCleanupKeep(titleId, !kept)} data-testid="hero-cleanup-keep" data-kept={kept}>
		{#snippet glyph()}
			<span class="shield" class:kept>
				<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
					<path d="M12 2.6 L19.2 5.3 V11.3 C19.2 16 16.1 19.6 12 21.4 C7.9 19.6 4.8 16 4.8 11.3 V5.3 Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
					{#if kept}
						<path d="M12 2.6 L19.2 5.3 V11.3 C19.2 16 16.1 19.6 12 21.4 C7.9 19.6 4.8 16 4.8 11.3 V5.3 Z M10.19 15.01 L10.40 15.17 L10.65 15.27 L10.91 15.30 L11.17 15.26 L11.42 15.16 L11.62 14.99 L16.12 10.29 L16.28 10.08 L16.37 9.84 L16.40 9.58 L16.36 9.32 L16.25 9.08 L16.09 8.88 L15.88 8.72 L15.64 8.63 L15.38 8.60 L15.12 8.64 L14.88 8.75 L14.68 8.91 L10.88 12.87 L9.31 11.29 L9.10 11.13 L8.86 11.03 L8.60 11.00 L8.34 11.03 L8.10 11.13 L7.89 11.29 L7.73 11.50 L7.63 11.74 L7.60 12.00 L7.63 12.26 L7.73 12.50 L7.89 12.71 Z" fill="currentColor" fill-rule="evenodd" />
					{:else}
						<circle cx="12" cy="11.7" r="3.7" fill="none" stroke="currentColor" stroke-width="1.4" />
						<path d="M12 9.6 V11.7 L13.5 12.7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
					{/if}
				</svg>
			</span>
		{/snippet}
	</ActionButton>
{/if}

<style>
	.shield { display: grid; place-items: center; color: rgb(255 255 255 / 78%); }
	.shield.kept { color: #5fd38d; }
</style>
