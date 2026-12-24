// Draws Lottie animations (what After Effects' Bodymovin exports) at any moment.
// The engine is ThorVG compiled to WebAssembly: animation data is only ever drawn,
// scripts inside it can't reach the app.

import type { DotLottie } from "@lottiefiles/dotlottie-web";

const WASM_URL = "/lottie/dotlottie-player.simd.wasm";
const LOAD_TIMEOUT_MS = 20_000;
/** Animations kept ready; the longest unused one goes first. */
const MAX_PLAYERS = 12;

interface Player {
	engine: DotLottie;
	canvas: OffscreenCanvas;
	totalFrames: number;
	seconds: number;
	size: { width: number; height: number };
	lastUsed: number;
	drawn: string;
}

export interface LottieInfo {
	width: number;
	height: number;
	seconds: number;
	totalFrames: number;
}

const players = new Map<string, Player>();
const loading = new Map<string, Promise<Player>>();
const failures = new Map<string, string>();
let uses = 0;

async function open(data: string): Promise<Player> {
	const { DotLottie: Engine } = await import("@lottiefiles/dotlottie-web");
	Engine.setWasmUrl(WASM_URL);
	const canvas = new OffscreenCanvas(16, 16);
	const engine = new Engine({
		canvas,
		data,
		autoplay: false,
		loop: false,
		useFrameInterpolation: true,
		layout: { fit: "fill", align: [0.5, 0.5] },
		renderConfig: { autoResize: false, devicePixelRatio: 1, freezeOnOffscreen: false },
	});
	try {
		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("it took too long to load")), LOAD_TIMEOUT_MS);
			const settle = (finish: () => void) => () => {
				clearTimeout(timer);
				finish();
			};
			engine.addEventListener("load", settle(resolve));
			engine.addEventListener("loadError", settle(() => reject(new Error("it isn't a Lottie animation this app can read"))));
		});
		const { width, height } = engine.animationSize();
		if (!(width > 0 && height > 0) || !(engine.totalFrames > 0)) throw new Error("it is empty");
		return {
			engine,
			canvas,
			totalFrames: engine.totalFrames,
			seconds: engine.duration,
			size: { width, height },
			lastUsed: ++uses,
			drawn: "",
		};
	} catch (error) {
		engine.destroy();
		throw error;
	}
}

function dropOldest(): void {
	if (players.size <= MAX_PLAYERS) return;
	const [key, player] = [...players].reduce((oldest, entry) => (entry[1].lastUsed < oldest[1].lastUsed ? entry : oldest));
	player.engine.destroy();
	players.delete(key);
}

/** Null when `key` can be drawn now or never will be; otherwise settles when it can. */
export function prepareLottie({ key, data }: { key: string; data: string }): Promise<void> | null {
	if (players.has(key) || failures.has(key)) return null;
	const pending =
		loading.get(key) ??
		open(data)
			.then((player) => {
				players.set(key, player);
				dropOldest();
				return player;
			})
			.finally(() => loading.delete(key));
	loading.set(key, pending);
	return pending.then(
		() => undefined,
		(error) => {
			failures.set(key, error instanceof Error ? error.message : String(error));
			console.warn("A Lottie animation couldn't be loaded", error);
		},
	);
}

/** Throws a readable reason when the file can't be used. */
export async function inspectLottie({ key, data }: { key: string; data: string }): Promise<LottieInfo> {
	await prepareLottie({ key, data });
	const player = players.get(key);
	if (!player) throw new Error(failures.get(key) ?? "it couldn't be read");
	return { ...player.size, seconds: player.seconds, totalFrames: player.totalFrames };
}

/** The picture at a frame, or null while it isn't loaded. Valid until the next call. */
export function drawLottie({ key, frame, width, height }: { key: string; frame: number; width: number; height: number }): OffscreenCanvas | null {
	const player = players.get(key);
	if (!player) return null;
	player.lastUsed = ++uses;
	const wanted = `${frame}|${width}x${height}`;
	if (player.drawn === wanted) return player.canvas;
	if (player.canvas.width !== width || player.canvas.height !== height) {
		player.canvas.width = width;
		player.canvas.height = height;
		player.engine.resize();
		// Forces a redraw: the engine skips a frame it believes is already shown.
		player.engine.setFrame(frame > 0.5 ? 0 : Math.min(1, player.totalFrames - 1));
	}
	player.engine.setFrame(frame);
	player.drawn = wanted;
	return player.canvas;
}
