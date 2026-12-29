<script lang="ts">
	import { t } from '#lib/core/i18n/i18n.svelte.ts';
	// Follow toggle for a title or artist, synced with the server.
	import ActionButton from './ActionButton.svelte';
	import { followLabel, followPath, setFollow, type FollowTarget } from './follow.ts';
	import { api, message } from '../core/api.ts';
	import { toasts } from '../core/toasts.svelte.ts';

	let { titleId, tmdb, kind }: { titleId?: number; tmdb?: string; kind: 'movie' | 'show' | 'artist' } = $props();

	let on = $state(false);
	let busy = $state(false);

	// A local title id wins; otherwise the tmdb id is used, and artists have no target.
	const target = $derived<FollowTarget | null>(titleId ? { titleId } : tmdb ? { tmdb, kind: kind === 'movie' ? 'movie' : 'show' } : null);

	// Another title starts off until its real state is in; a live update asks again for the same one, and the bell stays as it is until then.
	let shownFor = '';
	// Only the newest answer counts: not one asked for before another read or before the bell was pressed.
	let turn = 0;
	$effect(() => {
		const path = target ? followPath(target) : '';
		const mine = ++turn;
		if (path !== shownFor) on = false;
		shownFor = path;
		if (path) api.get<{ following: boolean }>(path).then((r) => mine === turn && (on = r.following), () => {});
	});

	async function flip() {
		busy = true;
		try {
			if (!target) return;
			const path = followPath(target);
			const now = await setFollow(api, target, !on);
			if (!target || followPath(target) !== path) return;
			on = now;
			turn++;
		} catch (err) {
			toasts.push(t('ui.followButton.couldntUpdate'), 'fail', { body: message(err) });
		} finally {
			busy = false;
		}
	}
</script>

<!-- HolyArrsDev: a calendar, since the bell means kept up to date. Icon only like upstream's. Not followed: glass like
Trailer, an empty calendar outline. Followed: the white fill with the calendar cut right through it, so the picture
behind shows in its lines (design Y2). The fill is its own layer so the cut-out leaves the hover label alone. -->
<ActionButton icon="calendar" class="follow-cal" label={followLabel(on)} pressed={on} {busy} onclick={flip} data-testid="follow" />

<style>
	:global(.ui-act.round.follow-cal[aria-pressed='true']) { background: transparent; border-color: transparent; color: transparent; }
	:global(.ui-act.round.follow-cal[aria-pressed='true'])::before {
		content: ''; position: absolute; inset: -1px; border-radius: inherit; background: rgb(255 255 255 / 92%); pointer-events: none;
		--cal: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4' fill='none' stroke='%23000' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
		-webkit-mask: var(--cal) center / 22px 22px no-repeat, linear-gradient(#000 0 0); -webkit-mask-composite: xor;
		mask: var(--cal) center / 22px 22px no-repeat, linear-gradient(#000 0 0); mask-composite: exclude;
	}
	:global(.ui-act.round.follow-cal[aria-pressed='true']:hover)::before { background: #fff; }
	:global(.ui-act.round.follow-cal[aria-pressed='true'] .tip) { color: var(--inverse-text); }
</style>
