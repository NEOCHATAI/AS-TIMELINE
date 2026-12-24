import { animate, column, move, row, shape, text, type TitleTemplate } from "../spec";
import { FONT, INK, LIFT, SOFT, WHITE } from "./palette";

export const openers: TitleTemplate[] = [
	{
		id: "opener-cinematic",
		name: "Cinematic",
		category: "Openers",
		keywords: ["film", "movie", "trailer", "wide"],
		seconds: 6,
		layers: [
			{
				at: "center",
				item: column({
					gap: 5.2,
					children: [
						text({ name: "Title", text: "The last light", size: 10, font: FONT.wide, weight: "500", caps: true, tracking: 42, leading: 1.4, look: { ...LIFT, ...animate({ enter: "cinematic", leave: "fade", seconds: 2.6 }) } }),
						shape({ name: "Line", shape: "rectangle", width: 22, height: 0.22, delay: 0.9, look: { fill: "#d9b36c", ...move({ enter: "draw-out", seconds: 1.1 }) } }),
						text({ name: "Credit", text: "A film by Ana Reyes", size: 2.7, font: FONT.wide, weight: "500", caps: true, tracking: 34, color: SOFT, delay: 1.3, look: { ...LIFT, ...animate({ enter: "soft-focus", leave: "fade" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "opener-poster",
		name: "Poster stack",
		category: "Openers",
		keywords: ["bold", "loud", "big", "trailer"],
		seconds: 5,
		layers: [
			{
				at: "left",
				item: column({
					gap: 4.2,
					children: [
						text({ name: "Kicker", text: "Season two", size: 3.4, font: FONT.wide, weight: "bold", caps: true, tracking: 22, color: INK, box: { color: "#ffd23f", x: 55, y: 42 }, delay: 0.35, look: animate({ enter: "wipe" }) }),
						text({ name: "Title", text: "Make it\nlouder", size: 31, font: FONT.poster, caps: true, leading: 1, look: { ...LIFT, ...animate({ enter: "mask-lines", seconds: 1.1 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "opener-outline",
		name: "Outline and solid",
		category: "Openers",
		keywords: ["hollow", "stroke", "fashion", "drop"],
		seconds: 5,
		layers: [
			{
				at: "center",
				item: column({
					gap: 3.4,
					children: [
						text({ name: "Outline", text: "Summer", size: 27, font: FONT.poster, caps: true, leading: 1, tracking: 2, look: { "fill.opacity": 0, "stroke.width": 1.6, "stroke.color": "#ffffff", ...animate({ enter: "mask-up", unit: "char", seconds: 1.1 }) } }),
						text({ name: "Solid", text: "Session", size: 27, font: FONT.poster, caps: true, leading: 1, tracking: 2, color: "#ff5c39", delay: 0.25, look: animate({ enter: "mask-down", unit: "char", seconds: 1.1 }) }),
					],
				}),
			},
		],
	},
	{
		id: "opener-editorial",
		name: "Editorial serif",
		category: "Openers",
		keywords: ["elegant", "magazine", "essay", "wedding"],
		seconds: 6,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 4.4,
					children: [
						row({
							gap: 3,
							children: [
								shape({ name: "Rule", shape: "rectangle", width: 12, height: 0.25, look: { fill: "#e8c9a0", ...move({ enter: "draw-right", seconds: 0.9 }) } }),
								text({ name: "Kicker", text: "A visual essay", size: 2.7, font: FONT.wide, weight: "500", caps: true, tracking: 26, color: "#e8c9a0", delay: 0.35, look: { ...LIFT, ...animate({ enter: "letters-fade", leave: "fade" }) } }),
							],
						}),
						text({ name: "Title", text: "Slow mornings\nin Lisbon", size: 15.5, font: FONT.serif, weight: "500", leading: 1.08, delay: 0.25, look: { ...LIFT, ...animate({ enter: "mask-lines", leave: "fade", seconds: 1.5 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "opener-neon",
		name: "Neon sign",
		category: "Openers",
		keywords: ["glow", "night", "club", "music", "80s"],
		seconds: 5,
		layers: [
			{
				at: "center",
				item: column({
					gap: 5,
					children: [
						text({ name: "Title", text: "Midnight radio", size: 13.5, font: FONT.tall, caps: true, tracking: 8, leading: 1.1, color: "#ffe9f6", look: { "glow.size": 30, "glow.color": "#ff2d95", "glow.strength": 120, "stroke.width": 0.8, "stroke.color": "#ff8ac8", ...animate({ enter: "neon", leave: "fade", seconds: 1.6 }) } }),
						text({ name: "Subtitle", text: "Open until late", size: 3.6, font: FONT.wide, weight: "600", caps: true, tracking: 30, color: "#d8fbff", delay: 0.9, look: { "glow.size": 45, "glow.color": "#19d3ff", "glow.strength": 110, ...animate({ enter: "neon", leave: "fade", seconds: 1.2 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "opener-slam",
		name: "Word slam",
		category: "Openers",
		keywords: ["impact", "hype", "sport", "gym"],
		seconds: 4,
		layers: [
			{ at: "center", item: text({ name: "Title", text: "No days off", size: 33, font: FONT.poster, caps: true, leading: 1, look: { ...LIFT, ...animate({ enter: "slam", leave: "fade", seconds: 1.3 }), "motion.loop": "handheld", "motion.loop.intensity": 40 } }) },
		],
	},
	{
		id: "opener-gradient",
		name: "Product launch",
		category: "Openers",
		keywords: ["gradient", "tech", "startup", "app", "modern"],
		seconds: 5,
		layers: [
			{
				at: "center",
				item: column({
					gap: 5.4,
					children: [
						text({ name: "Badge", text: "Now in beta", size: 2.9, font: FONT.sans, weight: "600", color: "#d9d4ff", box: { color: "#2a2350", x: 95, y: 62, radius: 100 }, look: animate({ enter: "fade-up", unit: "all" }) }),
						text({ name: "Title", text: "Meet your new\nfavourite tool", size: 13, font: FONT.sans, weight: "800", tracking: -3, leading: 1.08, delay: 0.15, look: { "gradient.enabled": true, "gradient.from": "#ffffff", "gradient.to": "#a99bff", ...animate({ enter: "fade-up", leave: "fade", seconds: 1.3 }) } }),
						text({ name: "Subtitle", text: "Everything you need. Nothing you don't.", size: 3.7, font: FONT.sans, weight: "500", color: SOFT, max: 90, leading: 1.4, delay: 0.75, look: animate({ enter: "blur", leave: "fade", unit: "word" }) }),
					],
				}),
			},
		],
	},
	{
		id: "opener-place",
		name: "Place and date",
		category: "Openers",
		keywords: ["travel", "vlog", "location", "coordinates"],
		seconds: 5,
		layers: [
			{
				at: "center",
				item: column({
					gap: 4.4,
					children: [
						text({ name: "Date", text: "14 March 2026", size: 3, font: FONT.wide, weight: "600", caps: true, tracking: 24, look: { ...LIFT, ...animate({ enter: "letters-fade", leave: "fade" }) } }),
						text({ name: "Place", text: "Kyoto", size: 29, font: FONT.wide, weight: "900", caps: true, tracking: -2, leading: 1, delay: 0.2, look: { ...LIFT, ...animate({ enter: "mask-letters", seconds: 1.2 }) } }),
						text({ name: "Coordinates", text: "35.0116° N   135.7681° E", size: 3, font: FONT.mono, color: SOFT, delay: 0.7, look: { ...LIFT, ...animate({ enter: "scramble", leave: "fade", accent: "#ff9f5a", seconds: 1.1 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "opener-handwritten",
		name: "Handwritten",
		category: "Openers",
		keywords: ["vlog", "personal", "script", "diary"],
		seconds: 5,
		layers: [
			{
				at: "center",
				item: column({
					gap: 3,
					children: [
						text({ name: "Title", text: "a day with us", size: 19, font: FONT.hand, weight: "bold", leading: 1, look: { ...LIFT, ...animate({ enter: "wipe", leave: "fade", seconds: 1.4 }) } }),
						shape({ name: "Underline", shape: "squiggle", width: 62, height: 4, delay: 1, look: { fill: "#ffb703", thickness: 5, waves: 4, ...move({ enter: "draw-right", leave: "fade", seconds: 0.7 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "opener-solid",
		name: "Color block",
		category: "Openers",
		keywords: ["solid", "background", "tutorial", "episode"],
		seconds: 4,
		solid: true,
		layers: [
			{ at: "center", bleed: true, item: shape({ name: "Background", shape: "rectangle", width: "fill", height: "fill", look: { fill: "#2b3aff", ...move({ enter: "slide-up", leave: "slide-up", seconds: 0.7 }) } }) },
			{
				at: "bottom-left",
				item: column({
					gap: 5.5,
					children: [
						text({ name: "Episode", text: "Episode 12", size: 3.5, font: FONT.sans, weight: "600", color: "#c9ceff", delay: 0.45, look: animate({ enter: "fade-up", unit: "all" }) }),
						text({ name: "Title", text: "How we shot it\nin one take", size: 16, font: FONT.sans, weight: "800", tracking: -4, leading: 1.02, color: WHITE, delay: 0.35, look: animate({ enter: "mask-lines", seconds: 1 }) }),
					],
				}),
			},
		],
	},
];
