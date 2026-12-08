// Talks to the HolyArrs server that served this page. The TV app lives at
// <base>/_app/tv/index.html, so the API is <base>/api/v1 on the same origin:
// the session cookie the sign-in sets is sent with every call, and changes
// carry the CSRF token /auth/me hands out.

/** Where HolyArrs is mounted: "" or a URL base such as "/holyarrs". */
export const root = typeof location === 'undefined' ? '' : location.pathname.split('/_app/tv/')[0].replace(/\/$/, '');

/** An address on this HolyArrs: its own pictures come without the base. */
export function own(path: string | null | undefined): string | null {
	if (!path) return null;
	if (/^https?:/.test(path)) return path;
	return path.startsWith(root + '/') && root ? path : root + path;
}

export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string
	) {
		super(message);
	}
}

let csrf = '';
let signedOut: () => void = () => {};

/** What to do when the server says the session is gone (show sign-in). */
export function onSignedOut(f: () => void): void {
	signedOut = f;
}

export function setCsrf(token: string): void {
	csrf = token;
}

export async function request<T>(method: string, path: string, body?: unknown, opts: { keepalive?: boolean; quiet401?: boolean } = {}): Promise<T> {
	const headers: Record<string, string> = { Accept: 'application/json' };
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;
	const r = await fetch(root + '/api/v1' + path, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
		credentials: 'same-origin',
		keepalive: opts.keepalive
	});
	if (r.status === 401 && !opts.quiet401) signedOut();
	if (!r.ok) {
		let msg = r.statusText;
		try {
			const j = (await r.json()) as { error?: string };
			if (j && j.error) msg = j.error;
		} catch {
			// not JSON: keep the status text
		}
		throw new ApiError(r.status, msg);
	}
	if (r.status === 204) return undefined as T;
	const text = await r.text();
	return (text ? JSON.parse(text) : undefined) as T;
}

export const get = <T>(path: string, opts?: { quiet401?: boolean }) => request<T>('GET', path, undefined, opts);
export const post = <T>(path: string, body?: unknown, opts?: { keepalive?: boolean }) => request<T>('POST', path, body ?? {}, opts);

export type Me = { id: number; name: string; csrf: string; role: string };

/** Who is signed in, or null. Keeps the CSRF token for later changes. */
export async function whoAmI(): Promise<Me | null> {
	try {
		const me = await get<Me>('/auth/me', { quiet401: true });
		setCsrf(me.csrf);
		return me;
	} catch (e) {
		if (e instanceof ApiError && e.status === 401) return null;
		throw e;
	}
}

/** Signs in with name and password. Answers a ticket when a two-factor code is needed next. */
export async function signIn(name: string, password: string): Promise<{ ticket?: string }> {
	const r = await request<{ two_factor?: boolean; ticket?: string }>('POST', '/auth/login', { name, password }, { quiet401: true });
	return r && r.two_factor ? { ticket: r.ticket } : {};
}

export async function signInCode(ticket: string, code: string): Promise<void> {
	await request('POST', '/auth/login/two-factor', { ticket, code }, { quiet401: true });
}

export async function signOut(): Promise<void> {
	await post('/auth/logout').catch(() => {});
	setCsrf('');
}
