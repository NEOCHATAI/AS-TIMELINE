import { animate, column, move, row, shape, shapeUnits, space, text, type TitleTemplate } from "../spec";
import { FONT, INK, LIFT, WHITE } from "./palette";

export const gaming: TitleTemplate[] = [
	{
		id: "gaming-glitch",
		name: "Glitch title",
		category: "Gaming",
		keywords: ["cyber", "stream", "esports", "digital"],
		seconds: 4,
		layers: [
			{
				at: "center",
				item: column({
					gap: 4.4,
					children: [
						text({ name: "Title", text: "Game on", size: 24, font: FONT.bold, caps: true, leading: 1, look: { "stroke.width": 0, ...animate({ enter: "glitch", loop: "glitch", seconds: 0.9 }), "shadow.enabled": true, "shadow.color": "#00e5ff", "shadow.opacity": 100, "shadow.blur": 0, "shadow.distance": 3.2, "shadow.angle": 180 } }),
						text({ name: "Subtitle", text: "Ranked climb, day 14", size: 3.5, font: FONT.tech, weight: "600", caps: true, tracking: 18, color: "#ff3d7f", delay: 0.5, look: animate({ enter: "scramble", leave: "fade", accent: "#00e5ff" }) }),
					],
				}),
			},
		],
	},
	{
		id: "gaming-pixel",
		name: "8-bit start",
		category: "Gaming",
		keywords: ["retro", "arcade", "pixel", "player"],
		seconds: 4,
		layers: [
			{
				at: "center",
				item: column({
					gap: 6,
					children: [
						text({ name: "Title", text: "Level 1", size: 13, font: FONT.pixel, caps: true, leading: 1.3, color: "#ffe14a", look: { "shadow.enabled": true, "shadow.color": "#d1206b", "shadow.opacity": 100, "shadow.blur": 0, "shadow.distance": 10, "shadow.angle": 135, ...animate({ enter: "typewriter", leave: "fade", seconds: 0.7 }) } }),
						text({ name: "Prompt", text: "Press start", size: 4, font: FONT.pixel, caps: true, leading: 1.3, delay: 0.8, look: { ...animate({ enter: "fade", leave: "fade", loop: "blink", seconds: 0.1 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "gaming-victory",
		name: "Victory",
		category: "Gaming",
		keywords: ["win", "gold", "champion", "trophy"],
		seconds: 4,
		layers: [
			{
				at: "center",
				item: column({
					gap: 3.6,
					children: [
						text({ name: "Title", text: "Victory", size: 26, font: FONT.poster, caps: true, italic: true, leading: 1.05, tracking: 2, look: { "gradient.enabled": true, "gradient.from": "#fff6c9", "gradient.middle": true, "gradient.via": "#ffc83d", "gradient.to": "#d9770a", "stroke.width": 2.6, "stroke.color": "#3b1d02", "stroke2.width": 1.1, "stroke2.color": "#ffdf80", "glow.size": 32, "glow.color": "#ffb020", "glow.strength": 70, ...animate({ enter: "slam", leave: "fade", seconds: 0.7 }) } }),
						row({
							pad: [5, 1.9],
							delay: 0.35,
							behind: [shape({ name: "Bar", shape: "slanted-box", width: "fill", height: "fill", look: { fill: "#1a0f05", slant: 60, opacity: 0.88, ...move({ enter: "draw-out", seconds: 0.4 }) } })],
							children: [text({ name: "Score", text: "18 wins in a row", size: 3.9, font: FONT.condensed, weight: "bold", caps: true, tracking: 12, color: "#ffe3a1", delay: 0.12, look: animate({ enter: "letters-fade", leave: "fade" }) })],
						}),
					],
				}),
			},
		],
	},
	{
		id: "gaming-popup",
		name: "Achievement",
		category: "Gaming",
		keywords: ["xp", "unlock", "badge", "notification", "popup"],
		seconds: 4,
		layers: [
			{
				at: "top",
				item: row({
					gap: 3,
					pad: [3, 2.7],
					behind: [shape({ name: "Panel", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fill: "#161a26", stroke: "#8b5cf6", strokeWidth: shapeUnits(0.35), strokeAlign: "inside", cornerRadius: 34, ...move({ enter: "spring", leave: "slide-up" }) } })],
					children: [
						shape({ name: "Star", shape: "star", width: 8, height: 8, delay: 0.15, look: { fill: "#ffd84d", fill2: "#ff9f1c", gradient: true, gradientAngle: 180, "motion.in": "spin", "motion.out": "slide-up", "motion.loop": "pulse" } }),
						column({
							gap: 2.4,
							align: "start",
							delay: 0.2,
							children: [
								text({ name: "Kicker", text: "Achievement unlocked", size: 2.5, font: FONT.sans, weight: "600", color: "#a994f7", look: move({ enter: "nudge-right", leave: "slide-up" }) }),
								text({ name: "Title", text: "Survived the night", size: 4.4, font: FONT.sans, weight: "bold", tracking: -1, delay: 0.05, look: move({ enter: "nudge-right", leave: "slide-up" }) }),
							],
						}),
						text({ name: "Points", text: "+250", size: 4.2, font: FONT.sans, weight: "800", color: "#ffd84d", delay: 0.35, look: move({ enter: "pop", leave: "slide-up" }) }),
						space({ width: 0.6 }),
					],
				}),
			},
		],
	},
	{
		id: "gaming-versus",
		name: "Versus",
		category: "Gaming",
		keywords: ["vs", "match", "fight", "teams", "tournament"],
		seconds: 4,
		layers: [
			{
				at: "center",
				item: row({
					gap: 3,
					folds: true,
					children: [
						row({
							pad: [6, 4.2],
							behind: [shape({ name: "Left panel", shape: "slanted-box", width: "fill", height: "fill", look: { fill: "#ff2e4d", slant: 24, ...move({ enter: "whip-right", leave: "whip-left" }) } })],
							children: [text({ name: "Left team", text: "Wolves", size: 11, font: FONT.condensed, weight: "900", italic: true, caps: true, look: move({ enter: "whip-right", leave: "whip-left" }) })],
						}),
						text({ name: "Versus", text: "VS", size: 9, font: FONT.poster, italic: true, delay: 0.3, look: { ...LIFT, ...move({ enter: "punch", leave: "fade" }) } }),
						row({
							pad: [6, 4.2],
							behind: [shape({ name: "Right panel", shape: "slanted-box", width: "fill", height: "fill", look: { fill: "#2563ff", slant: 24, ...move({ enter: "whip-left", leave: "whip-right" }) } })],
							children: [text({ name: "Right team", text: "Ravens", size: 11, font: FONT.condensed, weight: "900", italic: true, caps: true, look: move({ enter: "whip-left", leave: "whip-right" }) })],
						}),
					],
				}),
			},
		],
	},
	{
		id: "gaming-starting",
		name: "Starting soon",
		category: "Gaming",
		keywords: ["stream", "live", "waiting", "loading"],
		seconds: 10,
		poster: 6,
		solid: true,
		layers: [
			{ at: "center", bleed: true, item: shape({ name: "Background", shape: "rectangle", width: "fill", height: "fill", look: { fill: "#0b0716", fill2: "#2a0f52", gradient: true, gradientAngle: 160 } }) },
			{
				at: "center",
				item: column({
					gap: 6,
					children: [
						text({ name: "Title", text: "Starting soon", size: 13, font: FONT.tech, weight: "800", caps: true, leading: 1.15, look: { "glow.size": 40, "glow.color": "#a855f7", "glow.strength": 90, ...animate({ enter: "letters-up", leave: "fade" }) } }),
						shape({ name: "Progress", shape: "progress-bar", width: 70, height: 1.6, look: { fill: "#a855f7", fill2: "#22d3ee", gradient: true, run: "fill", track: "#2c1c4d" } }),
						text({ name: "Note", text: "Grab a drink, we'll be right there", size: 3.3, font: FONT.sans, weight: "500", color: "#c9bfe6", look: animate({ enter: "fade", leave: "fade" }) }),
					],
				}),
			},
		],
	},
	{
		id: "gaming-comic",
		name: "Comic hit",
		category: "Gaming",
		keywords: ["boom", "pow", "cartoon", "funny", "reaction"],
		seconds: 2.5,
		layers: [
			{
				at: "center",
				item: column({
					pad: [13, 14],
					behind: [shape({ name: "Burst", shape: "burst", width: "fill", height: "fill", look: { fill: "#ffd21f", stroke: "#111318", strokeWidth: shapeUnits(0.8), strokeAlign: "inside", points: 15, depth: 24, "motion.in": "punch", "motion.out": "pop", "motion.loop": "jelly", "motion.loop.intensity": 45 } })],
					children: [text({ name: "Word", text: "Boom!", size: 21, font: FONT.comic, caps: true, leading: 1, tracking: 3, color: "#ff3324", delay: 0.06, look: { "stroke.width": 5, "stroke.color": "#111318", "stroke2.width": 3.5, "stroke2.color": "#ffffff", "transform.rotate": -7, "motion.in": "punch", "motion.out": "pop", "motion.loop": "jelly", "motion.loop.intensity": 45 } })],
				}),
			},
		],
	},
];

export const news: TitleTemplate[] = [
	{
		id: "news-breaking",
		name: "Breaking news",
		category: "News",
		keywords: ["headline", "urgent", "broadcast", "tv"],
		seconds: 6,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 0,
					children: [
						text({ name: "Label", text: "Breaking news", size: 3.5, font: FONT.condensed, weight: "800", caps: true, tracking: 6, box: { color: "#d10f1f", x: 65, y: 58 }, look: animate({ enter: "wipe", seconds: 0.5 }) }),
						text({ name: "Headline", text: "Storm closes all northern ports", size: 6.6, font: FONT.condensed, weight: "bold", color: INK, leading: 1.2, max: 132, box: { color: WHITE, x: 35, y: 48 }, delay: 0.15, look: animate({ enter: "wipe", seconds: 0.7 }) }),
						text({ name: "Detail", text: "Ferries suspended until at least Thursday morning", size: 3.7, font: FONT.condensed, weight: "500", color: "#e9edf5", max: 132, leading: 1.3, box: { color: "#10182b", x: 62, y: 58 }, delay: 0.3, look: animate({ enter: "wipe", seconds: 0.7 }) }),
					],
				}),
			},
		],
	},
	{
		id: "news-live",
		name: "Live tag",
		category: "News",
		keywords: ["live", "stream", "red", "corner"],
		seconds: 8,
		layers: [
			{
				at: "top-left",
				item: row({
					gap: 2.2,
					children: [
						row({
							gap: 1.6,
							pad: [2.2, 1.7],
							behind: [shape({ name: "Tag", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fill: "#e11d2e", cornerRadius: 26, ...move({ enter: "pop", leave: "fade" }) } })],
							children: [
								shape({ name: "Dot", shape: "ellipse", width: 1.7, height: 1.7, look: { fill: "#ffffff", "motion.in": "fade", "motion.out": "fade", "motion.loop": "blink" } }),
								text({ name: "Live", text: "Live", size: 3.4, font: FONT.sans, weight: "800", caps: true, tracking: 6, look: move({ enter: "fade", leave: "fade" }) }),
							],
						}),
						text({ name: "Place", text: "City Hall, 21:04", size: 3.4, font: FONT.sans, weight: "600", delay: 0.15, look: { ...LIFT, ...animate({ enter: "slide-in", leave: "fade", unit: "all" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "news-ticker",
		name: "News crawl",
		category: "News",
		keywords: ["ticker", "scroll", "headlines", "bottom"],
		seconds: 14,
		poster: 7,
		layers: [
			{ at: "bottom", bleed: true, item: shape({ name: "Strip", shape: "rectangle", width: "fill", height: 9, look: { fill: "#0c1424", ...move({ enter: "slide-up", leave: "slide-down", seconds: 0.5 }) } }) },
			{ at: "bottom", bleed: true, offset: [0, -3.1], item: text({ name: "Headlines", text: "Markets close higher for a third day   •   Rail service returns on Monday   •   Museum reopens after two years   •   Rain expected this weekend", size: 3.9, font: FONT.sans, weight: "600", fit: "free", look: { "motion.loop": "crawl-left" } }) },
			{ at: "bottom-left", bleed: true, item: row({ pad: [3, 3.1], behind: [shape({ name: "Tag", shape: "rectangle", width: "fill", height: "fill", look: { fill: "#d10f1f", ...move({ enter: "slide-up", leave: "slide-down", seconds: 0.5 }) } })], children: [text({ name: "Tag text", text: "Latest", size: 3.9, font: FONT.sans, weight: "800", caps: true, tracking: 4, look: move({ enter: "slide-up", leave: "slide-down", seconds: 0.5 }) })] }) },
		],
	},
	{
		id: "news-fact",
		name: "Key figure",
		category: "News",
		keywords: ["number", "statistic", "data", "percent", "fact"],
		seconds: 5,
		layers: [
			{
				at: "left",
				item: row({
					gap: 3.4,
					children: [
						shape({ name: "Bar", shape: "rectangle", width: 1, height: "fill", look: { fill: "#22c1c3", ...move({ enter: "draw-up", seconds: 0.5 }) } }),
						column({
							gap: 4.4,
							align: "start",
							pad: [0, 1],
							delay: 0.15,
							children: [
								text({ name: "Figure", text: "72%", size: 25, font: FONT.sans, weight: "900", tracking: -5, leading: 1, look: { ...LIFT, ...animate({ enter: "mask-up", unit: "char" }) } }),
								text({ name: "Explanation", text: "of viewers decide in the first eight seconds", size: 4.4, font: FONT.sans, weight: "500", leading: 1.36, max: 60, delay: 0.25, look: { ...LIFT, ...animate({ enter: "fade-up", unit: "line" }) } }),
							],
						}),
					],
				}),
			},
		],
	},
];
