export const GIF_WIDTHS = [320, 480, 640, 800, 1080];
export const GIF_RATES = [10, 15, 20, 25];
/** Browsers slow down anything faster. */
export const MAX_GIF_FPS = 50;
const MAX_SIDE = 2000;

/** Keeps the shape of the project. A GIF is never bigger than the project, which would only add bytes. */
export function gifSize({ canvas, width }: { canvas: { width: number; height: number }; width: number }): { width: number; height: number } {
	const longest = Math.max(1, canvas.height / canvas.width);
	const fitted = Math.max(16, Math.round(Math.min(width, canvas.width, MAX_SIDE / longest)));
	return { width: fitted, height: Math.max(1, Math.round((fitted * canvas.height) / canvas.width)) };
}
