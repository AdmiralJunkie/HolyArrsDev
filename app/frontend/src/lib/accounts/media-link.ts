// The owner's account picker in Settings > Users: an account linked to someone else shows whose it is and cannot be picked.
export type ServerAccount = { id: string; name: string; taken_by?: number; taken_name?: string };

export function accountChoice(a: ServerAccount, userId: number, t: (key: string, vars?: Record<string, string | number>) => string): { label: string; taken: boolean } {
	if (!a.taken_by || a.taken_by === userId) return { label: a.name, taken: false };
	return { label: `${a.name} · ${t('settings.users.accountLinked', { name: a.taken_name ?? '' })}`, taken: true };
}

// A person's link to a media server account: Jellyfin, Emby, Silo, or a plugin's server ("plugin:<id>"). Plugin links are set by the owner only, never by signing in.
export const isServerLink = (provider: string): boolean => provider === 'jellyfin' || provider === 'emby' || provider === 'silo' || isPluginLink(provider);
export const isPluginLink = (provider: string): boolean => provider.startsWith('plugin:') && provider.length > 7;
/** The server's name as a person reads it: the plugin's id for a plugin server. */
export const linkWord = (provider: string): string => (provider === 'emby' ? 'Emby' : provider === 'silo' ? 'Silo' : isPluginLink(provider) ? provider.slice(7) : 'Jellyfin');

// My account > Linked sign-ins (HolyArrsDev): the owner's Jellyfin, Emby and Silo servers I may link, and my links to them.
export type MediaServer = { id: number; name: string; kind: 'jellyfin' | 'emby' | 'silo' | 'plugin'; offline?: boolean };
export type MediaLink = { provider: string; name: string; kept?: boolean };
export const mediaKindWord = linkWord;

// A server's choice in the Link menu: "Jellyfin · Den", or just the name when it already says the kind ("Jellyfin", "My Jellyfin").
export function mediaServerLabel(m: { name: string; kind: string }): string {
	const kind = mediaKindWord(m.kind);
	const name = m.name.trim();
	if (!name) return kind;
	return name.toLowerCase().includes(kind.toLowerCase()) ? name : `${kind} · ${name}`;
}

/**
 * What is wrong with one of my media server links (HolyArrsDev), or null:
 * gone: the owner has no server of that kind connected; offline: every one of that kind failed its last call;
 * reconnect: a Jellyfin server is back but my sign-in for playing went with the removed one (playerLost).
 */
export type LinkProblem = 'gone' | 'offline' | 'reconnect' | null;
export function linkProblem(l: MediaLink, servers: MediaServer[], playerLost: boolean): LinkProblem {
	if (isPluginLink(l.provider)) return null; // the owner's to look after (Settings > Users)
	const mine = servers.filter((s) => s.kind === l.provider);
	if (!mine.length) return 'gone';
	if (mine.every((s) => s.offline)) return 'offline';
	if (l.provider === 'jellyfin' && playerLost && !l.kept) return 'reconnect';
	return null;
}

/** How many of my media server links need attention (My account's page pill). */
export function accountIssues(links: MediaLink[], servers: MediaServer[], playerLost: boolean): number {
	return links.filter((l) => linkProblem(l, servers, playerLost)).length;
}

/** Kinds that LinkLogo draws a brand mark for (others keep their words, as a chip). */
export const hasLinkLogo = (kind: string) => kind === 'plex' || kind === 'jellyfin' || kind === 'emby' || kind === 'kodi';

/** I can use the built-in player (HolyArrsDev): a Jellyfin sign-in is kept for playing and a Jellyfin server is connected. */
export function playerReady(links: MediaLink[], servers: MediaServer[]): boolean {
	return links.some((l) => l.provider === 'jellyfin' && l.kept) && servers.some((s) => s.kind === 'jellyfin');
}

// A server whose one account counts for the owner with no link: Kodi keeps one watch state for the profile in use.
export type OwnerServer = { id: number; name: string; kind: string; account: string; error?: string };

/** The unpickable line for that account in the picker: "Master user · counts for the owner". */
export function ownerServerChoice(s: OwnerServer, t: (key: string, vars?: Record<string, string | number>) => string): string {
	return `${s.account || s.name} · ${t('settings.users.ownerServerChoice')}`;
}

/** The line under the picker: on the owner's row it says Kodi already counts for them; on anyone else's, that it can't be theirs. */
export function ownerServerNote(ss: OwnerServer[], forOwner: boolean, t: (key: string, vars?: Record<string, string | number>) => string): string {
	const names = ss.map((s) => s.name).join(', ');
	return t(forOwner ? 'settings.users.ownerServerYours' : 'settings.users.ownerServerOthers', { servers: names });
}
