// Lets something (the scopes) look at each finished frame. The compositor's
// canvas is only readable in the moment it has been drawn, so a listener has to
// copy from it right away, inside the call.

type Listener = (canvas: HTMLCanvasElement) => void;

const listeners = new Set<Listener>();
const requests = new Set<() => void>();

export const frameTap = {
	subscribe(listener: Listener): () => void {
		listeners.add(listener);
		return () => listeners.delete(listener);
	},

	/** True while someone is listening, so rendering can skip the work otherwise. */
	isActive(): boolean {
		return listeners.size > 0;
	},

	emit(canvas: HTMLCanvasElement): void {
		for (const listener of listeners) listener(canvas);
	},

	/** Asks the preview to draw the current frame again, e.g. when a scope opens on a paused picture. */
	requestFrame(): void {
		for (const request of requests) request();
	},

	onRequest(request: () => void): () => void {
		requests.add(request);
		return () => requests.delete(request);
	},
};
