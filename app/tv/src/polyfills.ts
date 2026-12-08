// Small stand-ins for features Chromium 79 (webOS 6) lacks that the app or
// its libraries call. Loaded before anything else (main.ts). Each one is
// added only where the browser has none of its own.

if (!String.prototype.replaceAll) {
	Object.defineProperty(String.prototype, 'replaceAll', {
		configurable: true,
		writable: true,
		value: function (this: string, find: string | RegExp, by: string | ((s: string, ...rest: unknown[]) => string)) {
			if (find instanceof RegExp) return this.replace(find, by as string);
			return this.split(find).join(typeof by === 'string' ? by : by(find));
		}
	});
}

function at<T>(this: ArrayLike<T>, i: number): T | undefined {
	const n = Math.trunc(i) || 0;
	return this[n < 0 ? this.length + n : n];
}
for (const proto of [Array.prototype, String.prototype] as object[]) {
	if (!('at' in proto)) Object.defineProperty(proto, 'at', { configurable: true, writable: true, value: at });
}

if (!Object.hasOwn) {
	Object.defineProperty(Object, 'hasOwn', {
		configurable: true,
		writable: true,
		value: (o: object, k: PropertyKey) => Object.prototype.hasOwnProperty.call(o, k)
	});
}

for (const proto of [Element.prototype, DocumentFragment.prototype, Document.prototype] as (Element | DocumentFragment | Document)[]) {
	if (!('replaceChildren' in proto)) {
		Object.defineProperty(proto, 'replaceChildren', {
			configurable: true,
			writable: true,
			value: function (this: ParentNode & Node, ...nodes: (Node | string)[]) {
				while (this.lastChild) this.removeChild(this.lastChild);
				this.append(...nodes);
			}
		});
	}
}

export {};
