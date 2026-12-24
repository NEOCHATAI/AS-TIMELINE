import type { Design, Frame, Shot } from "../types";
import { cut, enter, grade, grid, loop, nth, pattern, strips } from "./build";
import { playNumber } from "./titles";

const DRIFTS = ["ken-burns-in", "ken-burns-out", "handheld", "ken-burns-pan"] as const;

const quick = (clip: number): Shot => ({
	seconds: 0.5,
	frames: [{ clip, look: { ...loop(nth(DRIFTS, clip), 160), ...(clip % 3 === 0 ? enter("zoom-out", 0.18, 40) : {}) } }],
	...(clip % 4 === 2 ? { transition: cut("zoom-in", 0.2) } : {}),
});

export const beatCuts: Design = {
	id: "beat-cuts",
	name: "Beat cuts",
	category: "Fast",
	about: "Quick cuts on every beat, with bursts of split screens.",
	keywords: ["music", "hype", "sport", "montage", "rhythm", "short"],
	slots: 14,
	fewest: 8,
	keepsSound: false,
	look: grade("true-contrast"),
	shots: ({ count, shape }) => {
		/** Pictures that appear one after the other and share the canvas. */
		const burst = (first: number): Shot => ({
			seconds: 1,
			frames: strips({ parts: 3, shape }).map((cell, index): Frame => ({ clip: first + index, cell, ...(index > 0 ? { delay: index * 0.25, look: enter("slide-up", 0.15) } : {}) })),
		});
		const shots = pattern({
			count: count - 1,
			rounds: [
				{ takes: 1, make: ({ first }) => quick(first) },
				{ takes: 1, make: ({ first }) => quick(first) },
				{ takes: 1, make: ({ first }) => quick(first) },
				{ takes: 1, make: ({ first }) => ({ ...quick(first), seconds: 1 }) },
				{ takes: 3, make: ({ first }) => burst(first) },
			],
		});
		const ending: Shot = { seconds: 2, transition: cut("dip-white", 0.25), frames: [{ clip: count - 1, look: loop("ken-burns-in", 130) }] };
		return [...shots.map((shot, index) => (index === 0 ? { ...shot, titles: [{ title: "opener-slam", texts: { Title: "Let's go" }, seconds: 2 }] } : shot)), ending];
	},
};

export const gameHighlights: Design = {
	id: "game-highlights",
	name: "Game highlights",
	category: "Gaming",
	about: "Your best plays with glitches, a play counter and a win at the end.",
	keywords: ["gaming", "stream", "esports", "clips", "wins", "kills"],
	slots: 7,
	fewest: 4,
	keepsSound: true,
	look: grade("gaming"),
	shots: ({ count }) => {
		const play = (clip: number, seconds: number): Shot => ({
			seconds,
			transition: cut(nth(["glitch", "pixelate", "spin"], clip), 0.35),
			frames: [{ clip, look: clip % 2 === 0 ? loop("ken-burns-in", 120) : loop("handheld", 80), effects: clip % 3 === 2 ? [{ type: "rgb-split", params: {} }] : [] }],
			titles: [{ title: playNumber, texts: { Play: `Play ${clip}` }, seconds: 2 }],
		});
		const plays = Array.from({ length: Math.max(0, count - 2) }, (_, index) => {
			const shot = play(index + 1, nth([3, 2.4, 3.6], index));
			return index % 3 === 1 ? { ...shot, titles: [...(shot.titles ?? []), { title: "gaming-comic", delay: 0.8, seconds: 1.4 }] } : shot;
		});
		return [
			{ seconds: 3, frames: [{ clip: 0, look: loop("handheld", 150), effects: [{ type: "glitch", params: {} }] }], titles: [{ title: "gaming-glitch", texts: { Title: "Highlights", Subtitle: "Best plays of the week" } }] },
			...plays,
			{ seconds: 4, transition: cut("dip-white", 0.4), frames: [{ clip: count - 1, look: loop("ken-burns-out", 110) }], titles: [{ title: "gaming-victory", texts: { Score: "Thanks for watching" }, delay: 0.6 }] },
		];
	},
};

export const photoDump: Design = {
	id: "photo-dump",
	name: "Photo dump",
	category: "Social",
	about: "Printed photos fall onto a pile, page after page.",
	keywords: ["photos", "polaroid", "memories", "scrapbook", "collage", "month"],
	slots: 13,
	fewest: 4,
	keepsSound: false,
	look: grade("super-eight"),
	shots: ({ count, shape }) => {
		const spots: Record<typeof shape, Array<[number, number, number]>> = {
			wide: [[0.27, 0.42, -7], [0.7, 0.38, 5], [0.45, 0.64, 3], [0.8, 0.68, -5]],
			tall: [[0.36, 0.25, -6], [0.66, 0.42, 5], [0.34, 0.6, 4], [0.64, 0.77, -5]],
			square: [[0.3, 0.32, -6], [0.68, 0.36, 5], [0.36, 0.7, 4], [0.7, 0.72, -5]],
		};
		const size = { wide: { width: 0.38, height: 0.6 }, tall: { width: 0.62, height: 0.3 }, square: { width: 0.48, height: 0.48 } }[shape];
		const page = (first: number, takes: number): Shot => ({
			seconds: 1.4 + takes * 0.5,
			transition: cut("slide-up", 0.4),
			frames: [
				{ clip: first, isBackdrop: true, cell: { x: 0.5, y: 0.5, width: 1.12, height: 1.12 }, effects: [{ type: "blur", params: { intensity: 100 } }, { type: "grade-basic", params: { exposure: -0.5 } }] },
				...spots[shape].slice(0, takes).map(([x, y, rotate], index): Frame => ({
					clip: first + index,
					cell: { x, y, ...size },
					rotate,
					border: { size: 1.6, color: "#fbf8f1" },
					delay: index * 0.45,
					look: { ...enter("drop", 0.35), "motion.out": "none" },
				})),
			],
		});
		const pages = pattern({
			count,
			rounds: [
				{ takes: 4, make: ({ first }) => page(first, 4) },
				{ takes: 1, make: ({ first }) => ({ seconds: 1.4, transition: cut("dip-white", 0.2), frames: [{ clip: first, look: loop("ken-burns-in", 120) }] }) },
				{ takes: 3, make: ({ first }) => page(first, 3) },
				{ takes: 2, make: ({ first }) => page(first, 2) },
			],
		});
		return pages.map((shot, index) => (index === 0 ? { ...shot, titles: [{ title: "opener-handwritten", texts: { Title: "lately" }, delay: 0.3 }] } : shot));
	},
};

/** Four at once, for galleries that end on everybody. */
export const wall = ({ first }: { first: number }): Shot => ({
	seconds: 2.4,
	transition: cut("blur", 0.4),
	frames: grid({ columns: 2, rows: 2 }).map((cell, index): Frame => ({ clip: first + index, cell, ...(index > 0 ? { delay: index * 0.12, look: enter("pop", 0.35) } : {}) })),
});
