// HolyArrsDev: the built-in player's calls (mediaservers/player.go on the server).
import { api, ApiError } from '#lib/core/api.ts';
import { t } from '#lib/core/i18n/i18n.svelte.ts';

export type Started = { play: string; url: string; title: string; runtime_ticks: number };
export type Playable = { playable: boolean; reason?: string };

/** Whether I can play a Library title here (a movie a connected Jellyfin server has, with my sign-in kept). */
export const canPlay = (titleId: number) => api.get<Playable>(`/player/titles/${titleId}`);

/** Starts a movie: the play's id and its relayed playlist address. */
export const startPlay = (titleId: number) => api.post<Started>(`/player/titles/${titleId}/start`);

/** Ends a play so Jellyfin stops transcoding; also sent as the page goes, so it may outlive it. */
export function stopPlay(play: string): Promise<void> {
	return api.request<void>(`/player/plays/${play}/stop`, { method: 'POST', keepalive: true }).catch(() => {});
}

/** Why a movie did not start, in words, from the server's reason. */
export function whyNot(e: unknown): string {
	const reason = e instanceof ApiError ? String(e.body.reason ?? '') : '';
	switch (reason) {
		case 'sign_in':
			return t('mediaservers.player.whySignIn');
		case 'not_found':
			return t('mediaservers.player.whyNotFound');
		case 'no_server':
			return t('mediaservers.player.whyNoServer');
		case 'kind':
			return t('mediaservers.player.whyKind');
		case 'busy':
			return t('mediaservers.player.whyBusy');
		default:
			return t('mediaservers.player.whyServer');
	}
}
