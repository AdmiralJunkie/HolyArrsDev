// What the TV's screen shows of HDR and Dolby Vision. Chromium 79 can't tell (LG TVs don't report Dolby Vision to
// the browser), so it is asked of the TV itself, as Jellyfin's own LG app does: the TV's settings service answers
// tv.model.supportHDR and tv.config.supportDolbyHDRContents. The webOS app's launcher asks before it opens the TV
// app and passes the answers on in the address (?hdr=1&dv=1); this page keeps them for later starts, and asks the
// service itself when the address has none and the TV lets it.

export type TvCaps = { hdr: boolean | null; dv: boolean | null };

const KEPT = 'holyarrs.tvcaps';
const flag = (v: string | null) => (v === '1' ? true : v === '0' ? false : null);

/** The answers in an address (?hdr=1&dv=0), null for each it doesn't give. */
export function capsFrom(search: string): TvCaps {
	const q = new URLSearchParams(search);
	return { hdr: flag(q.get('hdr')), dv: flag(q.get('dv')) };
}

type Bridge = { onservicecallback: (raw: string) => void; call(uri: string, params: string): void; cancel?(): void };

/** Asks the TV's settings service; null when there's no service here or it doesn't answer within a second. */
function askTv(): Promise<TvCaps | null> {
	const Make = (window as unknown as { PalmServiceBridge?: new () => Bridge }).PalmServiceBridge;
	if (!Make) return Promise.resolve(null);
	return new Promise((done) => {
		const t = setTimeout(() => done(null), 1000);
		try {
			const b = new Make();
			b.onservicecallback = (raw) => {
				clearTimeout(t);
				try {
					const c = (JSON.parse(raw) || {}).configs || {};
					done({ hdr: c['tv.model.supportHDR'] === true, dv: c['tv.config.supportDolbyHDRContents'] === true });
				} catch {
					done(null);
				}
			};
			b.call('luna://com.webos.service.config/getConfigs', JSON.stringify({ configNames: ['tv.model.supportHDR', 'tv.config.supportDolbyHDRContents'] }));
		} catch {
			clearTimeout(t);
			done(null);
		}
	});
}

let known: Promise<TvCaps> | null = null;

/** The TV's answers: from the address, else from an earlier start, else asked now; nulls where nothing says. */
export function tvCaps(): Promise<TvCaps> {
	if (known) return known;
	known = (async () => {
		const given = capsFrom(location.search);
		if (given.hdr !== null || given.dv !== null) {
			try {
				localStorage.setItem(KEPT, JSON.stringify(given));
			} catch {
				// not kept: the launcher passes them again next start
			}
			return given;
		}
		try {
			const kept = JSON.parse(localStorage.getItem(KEPT) || 'null');
			if (kept && typeof kept === 'object') return { hdr: kept.hdr ?? null, dv: kept.dv ?? null };
		} catch {
			// nothing usable kept
		}
		return (await askTv()) || { hdr: null, dv: null };
	})();
	return known;
}
