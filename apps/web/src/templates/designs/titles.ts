// Titles that only make sense inside a ready-made edit, in the same language as
// the Titles panel, so they are laid out for every canvas and stay editable.

import { animate, column, move, row, shape, shapeUnits, space, text, type Layer, type TitleTemplate } from "@/titles/spec";
import { FONT, INK, LIFT, SOFT, WHITE } from "@/titles/templates/palette";

const own = (template: Omit<TitleTemplate, "category" | "seconds">): TitleTemplate => ({ category: "Minimal", seconds: 4, ...template });

/** Darkens the picture, so words on it can be read. */
export const shade = (strength: number): Layer => ({
	at: "center",
	bleed: true,
	item: shape({ name: "Shade", shape: "rectangle", width: "fill", height: "fill", look: { fill: `rgba(6,8,14,${strength})`, ...move({ enter: "fade", seconds: 0.6 }) } }),
});

/** Name and one line about a product, beside its picture. */
export const feature = own({
	id: "template-feature",
	name: "Feature",
	layers: [
		{
			at: "right",
			widest: 0.4,
			item: column({
				gap: 3.6,
				align: "start",
				children: [
					text({ name: "Number", text: "01", size: 3.4, font: FONT.grotesk, weight: "bold", color: INK, box: { color: "#c6ff3d", x: 60, y: 50, radius: 100 }, look: move({ enter: "spring", leave: "fade" }) }),
					text({ name: "Feature", text: "Made to last", size: 9.5, font: FONT.grotesk, weight: "bold", tracking: -3, leading: 1.05, delay: 0.12, look: { ...LIFT, ...animate({ enter: "mask-up", leave: "fade", unit: "line", seconds: 0.8 }) } }),
					text({ name: "Detail", text: "Say in one line why it matters", size: 3.8, font: FONT.grotesk, weight: "500", color: SOFT, leading: 1.35, delay: 0.28, look: { ...LIFT, ...animate({ enter: "fade-up", leave: "fade", unit: "line" }) } }),
				],
			}),
		},
	],
	tall: [
		{
			at: "bottom",
			item: column({
				gap: 3.4,
				children: [
					text({ name: "Number", text: "01", size: 4, font: FONT.grotesk, weight: "bold", color: INK, box: { color: "#c6ff3d", x: 60, y: 50, radius: 100 }, look: move({ enter: "spring", leave: "fade" }) }),
					text({ name: "Feature", text: "Made to last", size: 11, font: FONT.grotesk, weight: "bold", tracking: -3, leading: 1.05, delay: 0.12, look: { ...LIFT, ...animate({ enter: "mask-up", leave: "fade", unit: "line", seconds: 0.8 }) } }),
					text({ name: "Detail", text: "Say in one line why it matters", size: 4.6, font: FONT.grotesk, weight: "500", color: SOFT, leading: 1.35, delay: 0.28, look: { ...LIFT, ...animate({ enter: "fade-up", leave: "fade", unit: "line" }) } }),
				],
			}),
		},
	],
});

const tag = ({ name, words, color, ink, delay = 0 }: { name: string; words: string; color: string; ink: string; delay?: number }) =>
	text({ name, text: words, size: 4.4, font: FONT.wide, weight: "800", caps: true, tracking: 8, color: ink, box: { color, x: 70, y: 62, radius: 100 }, delay, look: move({ enter: "spring", leave: "fade" }) });

export const beforeTag = own({ id: "template-before", name: "Before", layers: [{ at: "bottom", item: tag({ name: "Label", words: "Before", color: "rgba(12,14,20,0.78)", ink: WHITE }) }] });
export const afterTag = own({ id: "template-after", name: "After", layers: [{ at: "bottom", item: tag({ name: "Label", words: "After", color: "#3ddc97", ink: INK }) }] });

/** Both names at once, and the line between the two pictures. */
export const compare = own({
	id: "template-compare",
	name: "Side by side",
	layers: [
		{ at: "center", bleed: true, item: shape({ name: "Line", shape: "rectangle", width: 0.9, height: "fill", look: { fill: "#ffffff", ...move({ enter: "draw-down", leave: "fade", seconds: 0.6 }) } }) },
		{ at: "bottom-left", item: tag({ name: "First", words: "Before", color: "rgba(12,14,20,0.78)", ink: WHITE, delay: 0.25 }) },
		{ at: "bottom-right", item: tag({ name: "Second", words: "After", color: "#3ddc97", ink: INK, delay: 0.35 }) },
	],
	tall: [
		{ at: "center", bleed: true, item: shape({ name: "Line", shape: "rectangle", width: "fill", height: 0.9, look: { fill: "#ffffff", ...move({ enter: "draw-right", leave: "fade", seconds: 0.6 }) } }) },
		{ at: "top-left", item: tag({ name: "First", words: "Before", color: "rgba(12,14,20,0.78)", ink: WHITE, delay: 0.25 }) },
		{ at: "bottom-right", item: tag({ name: "Second", words: "After", color: "#3ddc97", ink: INK, delay: 0.35 }) },
	],
});

/** A place in a list: a huge number and its name. */
export const place = own({
	id: "template-place",
	name: "Place in the list",
	layers: [
		{ at: "bottom", bleed: true, item: shape({ name: "Shade", shape: "rectangle", width: "fill", height: 62, look: { fill: "rgba(0,0,0,0)", fill2: "rgba(0,0,0,0.82)", gradient: true, gradientAngle: 180, ...move({ enter: "fade", seconds: 0.3 }) } }) },
		{
			at: "bottom-left",
			item: row({
				gap: 4,
				align: "end",
				children: [
					text({ name: "Number", text: "5", size: 40, font: FONT.poster, leading: 1, color: "#ffe14a", fit: "shrink", look: { ...LIFT, ...move({ enter: "punch", leave: "fade" }) } }),
					column({
						gap: 2.4,
						align: "start",
						delay: 0.2,
						children: [
							text({ name: "Name", text: "Name of this one", size: 8, font: FONT.condensed, weight: "800", caps: true, leading: 1.05, max: 90, look: { ...LIFT, ...animate({ enter: "slide-in", leave: "fade", unit: "line" }) } }),
							text({ name: "Why", text: "Why it is on the list", size: 3.8, font: FONT.sans, weight: "500", color: SOFT, max: 90, delay: 0.1, look: { ...LIFT, ...animate({ enter: "slide-in", leave: "fade", unit: "line" }) } }),
							space({ height: 3 }),
						],
					}),
				],
			}),
		},
	],
});

/** Name of the show on top, a line that fills up at the bottom; the room above it is for captions. */
export const showName = own({
	id: "template-show",
	name: "Show name",
	layers: [
		{
			at: "top",
			item: column({
				gap: 1.6,
				children: [
					text({ name: "Show", text: "Name of the show", size: 3, font: FONT.sans, weight: "600", caps: true, tracking: 12, color: "#ff9d5c", look: animate({ enter: "fade-up", leave: "fade", unit: "all" }) }),
					text({ name: "Topic", text: "What this clip is about", size: 5.4, font: FONT.sans, weight: "800", tracking: -2, leading: 1.15, max: 130, delay: 0.12, look: { ...LIFT, ...animate({ enter: "fade-up", leave: "fade", unit: "line" }) } }),
				],
			}),
		},
		{ at: "bottom", bleed: true, item: shape({ name: "Progress", shape: "progress-bar", width: "fill", height: 1.1, look: { fill: "#ff9d5c", run: "fill", track: "rgba(255,255,255,0.18)" } }) },
	],
});

const balloon = ({ name, color, size, delay }: { name: string; color: string; size: number; delay: number }) =>
	shape({ name, shape: "ellipse", width: size, height: size * 1.2, delay, look: { fill: color, fill2: "#ffffff", gradient: true, gradientAngle: 40, opacity: 0.92, "motion.in": "rise", "motion.out": "slide-up", "motion.loop": "float" } });

export const birthday = own({
	id: "template-birthday",
	name: "Birthday wish",
	layers: [
		shade(0.28),
		{ at: "left", offset: [2, -16], item: balloon({ name: "Pink balloon", color: "#ff5d8f", size: 15, delay: 0.1 }) },
		{ at: "right", offset: [-3, -20], item: balloon({ name: "Yellow balloon", color: "#ffd166", size: 18, delay: 0.25 }) },
		{ at: "bottom-right", offset: [-18, -8], item: balloon({ name: "Blue balloon", color: "#4cc9f0", size: 11, delay: 0.4 }) },
		{
			at: "center",
			item: column({
				gap: 2,
				children: [
					text({ name: "Wish", text: "Happy birthday", size: 17, font: FONT.hand, weight: "bold", leading: 1.05, look: { ...LIFT, ...animate({ enter: "wipe", leave: "fade", seconds: 1.1 }) } }),
					text({ name: "Name", text: "Name", size: 9, font: FONT.round, weight: "800", caps: true, tracking: 10, color: "#ffd166", delay: 0.5, look: { ...LIFT, ...animate({ enter: "word-pop", leave: "fade" }) } }),
				],
			}),
		},
	],
});

export const withLove = own({
	id: "template-with-love",
	name: "With love",
	layers: [
		shade(0.4),
		{
			at: "center",
			item: column({
				gap: 3.4,
				children: [
					shape({ name: "Heart", shape: "heart", width: 13, height: 12.4, look: { fill: "#ff2d55", fill2: "#ff7a9c", gradient: true, gradientAngle: 0, "motion.in": "elastic", "motion.out": "pop", "motion.loop": "heartbeat" } }),
					text({ name: "Text", text: "With love from all of us", size: 9, font: FONT.hand, weight: "bold", delay: 0.25, look: { ...LIFT, ...animate({ enter: "fade-up", leave: "fade", unit: "word" }) } }),
				],
			}),
		},
	],
});

/** A small number of each day in a diary. */
export const day = own({
	id: "template-day",
	name: "Day",
	layers: [
		{
			at: "top-left",
			item: row({
				gap: 2.4,
				children: [
					shape({ name: "Bar", shape: "rectangle", width: 0.5, height: 9, look: { fill: "#ffd9a0", ...move({ enter: "draw-down", leave: "fade", seconds: 0.5 }) } }),
					column({
						gap: 1,
						align: "start",
						children: [
							text({ name: "Day", text: "Day one", size: 3, font: FONT.wide, weight: "600", caps: true, tracking: 16, color: "#ffd9a0", delay: 0.1, look: { ...LIFT, ...animate({ enter: "slide-in", leave: "fade", unit: "all" }) } }),
							text({ name: "Place", text: "Where we were", size: 5.4, font: FONT.serif, weight: "600", delay: 0.18, look: { ...LIFT, ...animate({ enter: "slide-in", leave: "fade", unit: "all" }) } }),
						],
					}),
				],
			}),
		},
	],
});

/** Words of the lyric or quote, one part per clip. */
export const verse = own({
	id: "template-verse",
	name: "Verse",
	layers: [
		shade(0.38),
		{
			at: "center",
			item: text({ name: "Line", text: "Write the first line here", size: 9.5, font: FONT.serif, weight: "600", italic: true, leading: 1.25, max: 130, delay: 0.2, look: { ...LIFT, ...animate({ enter: "blur", leave: "fade", unit: "word", seconds: 1.4 }) } }),
		},
	],
});

/** A counter in the corner of highlights. */
export const playNumber = own({
	id: "template-play",
	name: "Play number",
	layers: [
		{
			at: "top-left",
			item: row({
				pad: [3.2, 2.2],
				behind: [shape({ name: "Panel", shape: "slanted-box", width: "fill", height: "fill", look: { fill: "#8b5cf6", slant: 24, stroke: "#c4b5fd", strokeWidth: shapeUnits(0.25), strokeAlign: "inside", ...move({ enter: "whip-right", leave: "whip-left" }) } })],
				children: [text({ name: "Play", text: "Play 1", size: 4.6, font: FONT.tech, weight: "800", caps: true, tracking: 6, look: move({ enter: "whip-right", leave: "whip-left" }) })],
			}),
		},
	],
});
