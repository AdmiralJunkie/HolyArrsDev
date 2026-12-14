// In-app yes/no question for Remove, Restore, Stop and similar actions, in place of the browser's own confirm() box.
// `yes` names the action on the button ("Remove", "Restore"); `danger` paints it red for actions that lose something.
// `no` names the second button; resolve gets true (yes), false (the second button) or null (the sheet closed).
// `warn` adds a line in red under the question for what else it will do (HolyArrsDev).
export type AskOptions = { yes?: string; no?: string; danger?: boolean; center?: boolean; warn?: string };
type Asked = { message: string; yes?: string; no?: string; danger: boolean; center?: boolean; warn?: string; resolve: (said: boolean | null) => void };

export const asking = $state<{ now: Asked | null }>({ now: null });

// Resolves true when the person confirms, false when they cancel or close the sheet.
export function ask(message: string, opts: AskOptions = {}): Promise<boolean> {
	asking.now?.resolve(null);
	return new Promise((resolve) => {
		asking.now = { message, yes: opts.yes, no: opts.no, danger: opts.danger ?? false, warn: opts.warn, resolve: (said) => resolve(said === true) };
	});
}

// like ask, for a question whose second button is an action of its own (opts.no, e.g. "Restore partly
// kept"): resolves true (yes), false (that button) or null (the sheet closed: do neither).
export function choose(message: string, opts: AskOptions = {}): Promise<boolean | null> {
	asking.now?.resolve(null);
	return new Promise((resolve) => {
		asking.now = { message, yes: opts.yes, no: opts.no, danger: opts.danger ?? false, center: opts.center, warn: opts.warn, resolve };
	});
}

export function answer(said: boolean | null) {
	const a = asking.now;
	asking.now = null;
	a?.resolve(said);
}
