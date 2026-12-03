<script lang="ts">
	// HolyArrsDev: Play in the Library views, for a movie or show that is in the Library and that I can play here (a
	// connected media server keeps my sign-in and has it). The server Play offers first (the one I last played from,
	// else the first) comes from one request for every title shown (wantPlay in lib/core/trailer/theater.svelte.ts).
	// Its looks: button, beside the kept bell in the Overview view (like a poster's Open button); pill, on a poster's
	// details (like the Follow button); icon, first in the Rows and Banners views' hover buttons.
	import { t as tr } from '#lib/core/i18n/i18n.svelte.ts';
	import Icon from '#lib/ui/Icon.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { LinkLogo } from '#lib/accounts/index.ts';
	import { libraryPlay, openPlayer, player, wantPlay } from '#lib/core/trailer/theater.svelte.ts';
	import type { TitleView } from '#lib/core/types.ts';

	let { t, look, tabindex }: { t: TitleView; look: 'button' | 'pill' | 'icon'; tabindex?: number } = $props();

	// A file is there: the same test the Library's own state uses; a show with an episode in it plays my next one.
	const have = $derived(t.kind === 'show' ? (t.show?.in_library ?? 0) > 0 : t.kind === 'movie' && (t.slots ?? []).some((s) => s.state === 'in_library' || s.state === 'no_hardlink' || !!s.file));
	$effect(() => {
		if (player.ready && have && !(t.id in libraryPlay.titles)) wantPlay(t.id);
	});
	const pick = $derived(player.ready && have ? libraryPlay.titles[t.id] : null);
	const kindName: Record<string, string> = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby' };
	const label = $derived(pick ? tr('mediaservers.player.playFromTitle', { title: t.name, server: kindName[pick.kind] ?? pick.name }) : '');

	function play(e: Event) {
		e.preventDefault();
		e.stopPropagation();
		if (pick) openPlayer(t.id, t.name, pick.server);
	}
</script>

{#if pick}
	{#if look === 'icon'}
		<IconButton icon="play" size="sm" tipSide="below-end" {label} {tabindex} onclick={play} data-testid="library-play" />
	{:else}
		<button type="button" class="lplay {look}" aria-label={label} title={label} {tabindex} onclick={play} data-testid="library-play">
			<Icon name="play" size={look === 'pill' ? 13 : 14} />
			<span>{tr('mediaservers.player.playFrom')}</span>
			<LinkLogo kind={pick.kind} size={look === 'pill' ? 13 : 15} label={kindName[pick.kind] ?? pick.kind} />
		</button>
	{/if}
{/if}

<style>
	.lplay { display: inline-flex; align-items: center; gap: 5px; flex: none; border: 0; border-radius: 99px; font-weight: 600; line-height: 1; white-space: nowrap; cursor: pointer; transition: background var(--dur-fast) var(--ease-out), transform var(--dur-fast) var(--ease-out); }
	.lplay:active { transform: scale(0.94); }
	.lplay:focus-visible { outline: none; box-shadow: var(--focus-ring); }
	/* Like a poster's Open button. */
	.button { height: 28px; padding: 0 11px 0 9px; font-size: 13px; font-family: var(--font-text, inherit); color: var(--text); background: color-mix(in srgb, var(--text) 10%, transparent); }
	.button:hover { background: color-mix(in srgb, var(--text) 16%, transparent); }
	/* Like the Follow button: frosted and see-through. On a poster it floats on the art, centred just above the details
	   (it sits in them, so it shows and hides with them, but takes none of their room); it takes clicks though the
	   details don't. */
	.pill { position: absolute; bottom: 100%; left: 50%; translate: -50% calc(-1 * clamp(6px, 5cqi, 10px)); height: clamp(24px, 19cqi, 30px); padding: 0 clamp(7px, 6cqi, 10px) 0 clamp(6px, 5cqi, 8px); font-size: clamp(11px, 8cqi, 13px); color: #fff; border: 1px solid rgb(255 255 255 / 26%); background: rgb(16 16 20 / 58%); box-shadow: 0 6px 18px -6px rgb(0 0 0 / 60%); text-shadow: 0 1px 2px rgb(0 0 0 / 45%); backdrop-filter: blur(20px) saturate(170%); -webkit-backdrop-filter: blur(20px) saturate(170%); pointer-events: auto; }
	/* Dark glass, not the Follow button's white tint: on a poster the pill sits on bright art and must still read. */
	.pill:hover { background: rgb(16 16 20 / 74%); border-color: rgb(255 255 255 / 38%); }
</style>
