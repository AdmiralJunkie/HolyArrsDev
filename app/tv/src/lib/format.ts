// Small text helpers for times and lines on screen.

/** Jellyfin counts time in ticks: 10,000,000 a second. */
export const TICKS = 10_000_000;

/** h:mm:ss, or m:ss under an hour. */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const sec = s % 60;
	const two = (n: number) => (n < 10 ? '0' : '') + n;
	return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

/** "1h 52m", or "48m". */
export function runtime(minutes: number | undefined | null): string {
	if (!minutes || minutes <= 0) return '';
	const h = Math.floor(minutes / 60);
	const m = Math.round(minutes % 60);
	return h > 0 ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

/** Minutes left of a part-watched item: "26 min left". */
export function minutesLeft(resumeTicks: number, runtimeTicks: number): string {
	const left = Math.max(1, Math.round((runtimeTicks - resumeTicks) / TICKS / 60));
	return `${left} min left`;
}

/** An episode's short name: S1 E3, or S1 E1-2 for a file holding both. */
export function epCode(e: { season: number; episode: number; last?: number }): string {
	const last = e.last !== undefined && e.last > e.episode ? e.last : 0;
	return last ? `S${e.season} E${e.episode}-${last}` : `S${e.season} E${e.episode}`;
}

/** Joins the parts that are there with a middle dot. */
export function dots(...parts: (string | number | undefined | null | false)[]): string {
	return parts.filter((p) => p !== undefined && p !== null && p !== false && p !== '').join(' · ');
}
