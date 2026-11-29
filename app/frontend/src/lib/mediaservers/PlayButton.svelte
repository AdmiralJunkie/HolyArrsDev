<script lang="ts">
	// HolyArrsDev: Play on a movie's page. Shows only when I can play it here: my Jellyfin sign-in is kept for
	// playing (player.ready) and the server says a connected Jellyfin server has the movie for me.
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	import ActionButton from '#lib/ui/ActionButton.svelte';
	import { player, openPlayer } from '#lib/core/player.svelte.ts';
	import { canPlay } from './player-api.ts';

	let { titleId, title }: { titleId: number; title: string } = $props();

	let playable = $state(false);

	$effect(() => {
		const id = titleId;
		const ready = player.ready;
		playable = false;
		if (!ready) return;
		canPlay(id).then(
			(r) => {
				if (id === titleId) playable = r.playable;
			},
			() => {}
		);
	});
</script>

{#if playable}
	<ActionButton icon="play" primary label={t('mediaservers.player.playTitle', { title })} caption={t('mediaservers.player.play')} onclick={() => openPlayer(titleId, title)} data-testid="hero-play" />
{/if}
