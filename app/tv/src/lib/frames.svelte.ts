// Whether the frame counter shows, remembered on this TV.
const KEY = 'holyarrs.frames';

function saved(): boolean {
	try {
		return localStorage.getItem(KEY) === '1';
	} catch {
		return false;
	}
}

export const frames = $state({ on: saved() });

export function setFrames(on: boolean): void {
	frames.on = on;
	try {
		if (on) localStorage.setItem(KEY, '1');
		else localStorage.removeItem(KEY);
	} catch {
		// no storage: on until the app closes
	}
}
