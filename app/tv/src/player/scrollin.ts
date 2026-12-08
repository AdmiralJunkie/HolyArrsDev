// The panels' lists scroll themselves: the remote's focus moves don't scroll (remote.ts focuses without it), so
// a list keeps the focused row in view, with a little room above and below.

/** Scrolls list so el shows with room around it. */
export function keepInView(list: HTMLElement, el: HTMLElement, room = 40): void {
	const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
	const bottom = top + el.offsetHeight;
	if (top - room < list.scrollTop) list.scrollTop = Math.max(0, top - room);
	else if (bottom + room > list.scrollTop + list.clientHeight) list.scrollTop = bottom + room - list.clientHeight;
}

/** A focusin handler for a list: keeps whatever gets focus in it in view. */
export function scrollOnFocus(e: FocusEvent): void {
	const list = e.currentTarget as HTMLElement;
	const el = e.target as HTMLElement;
	if (el && el !== list) keepInView(list, el);
}
