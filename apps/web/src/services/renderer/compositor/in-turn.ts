// The engine has one canvas, and the graphics card helpers keep theirs between
// calls. Whoever builds a picture has them to itself until it is copied away.

let last: Promise<unknown> = Promise.resolve();

/** `draw` must not wait for another picture that is drawn in turn. */
export function inTurn<T>(draw: () => Promise<T>): Promise<T> {
	const mine = last.then(draw, draw);
	last = mine.catch(() => {});
	return mine;
}
