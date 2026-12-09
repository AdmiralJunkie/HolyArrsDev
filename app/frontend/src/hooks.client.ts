// A page that breaks in the browser says why, on the error page and in the
// console, so a screenshot is enough to find the cause ("Internal Error" alone
// says nothing). Not-found pages keep their plain words.
export const handleError = ({ error, status }: { error: unknown; status: number }) => {
	console.error(error);
	const e = error as { status?: number; message?: unknown } | null;
	if (status === 404 || e?.status === 404) return { message: 'Not Found' };
	const why = error instanceof Error ? error.message : typeof e?.message === 'string' ? e.message : String(error);
	return { message: `Internal Error: ${why}`.slice(0, 300) };
};

// Registers the service worker that lets Chrome offer to install HolyArrs as an
// app. Its address comes from the manifest link, which the server already puts
// under the URL base when HolyArrs runs behind a proxy at a sub-path. It waits
// for the page to finish loading so it never slows the first screen.
function registerWorker() {
	const manifest = document.querySelector<HTMLLinkElement>('link[rel=manifest]');
	if (!manifest || !('serviceWorker' in navigator) || !window.isSecureContext) return;
	const root = new URL('../', manifest.href);
	navigator.serviceWorker.register(new URL('sw.js', root), { scope: root.pathname }).catch(() => {});
}
if (document.readyState === 'complete') registerWorker();
else addEventListener('load', registerWorker, { once: true });
