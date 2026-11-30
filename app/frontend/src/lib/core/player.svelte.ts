// HolyArrsDev: the built-in Jellyfin player's shared state, in core so any part of the app (a tile's hover card in
// lib/ui included) can open it. The player itself (lib/mediaservers/Player.svelte) is mounted once in the app frame and
// shows while open is set.
// ready: I have a Jellyfin sign-in kept for playing here and a Jellyfin server is connected (set from My account's
// links by lib/accounts); Play buttons show only then.

// server: the media server to play from (an id from the Play menu); none plays from the one I used last.
export type PlayerOpen = { titleId: number; title: string; server?: number };

export const player = $state<{ ready: boolean; open: PlayerOpen | null }>({ ready: false, open: null });

export function openPlayer(titleId: number, title: string, server?: number): void {
	player.open = { titleId, title, server };
}

export function closePlayer(): void {
	player.open = null;
}
