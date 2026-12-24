import { animate, column, move, row, shape, shapeUnits, space, text, type TitleTemplate } from "../spec";
import { FONT, INK, LIFT, WHITE } from "./palette";

export const social: TitleTemplate[] = [
	{
		id: "social-subscribe",
		name: "Subscribe button",
		category: "Social",
		keywords: ["bell", "channel", "button", "reminder"],
		seconds: 4,
		layers: [
			{
				at: "bottom",
				item: row({
					gap: 2.4,
					children: [
						text({ name: "Button", text: "Subscribe", size: 5, font: FONT.sans, weight: "bold", tracking: -1, box: { color: "#e5202b", x: 62, y: 62, radius: 100 }, look: { ...move({ enter: "spring", leave: "pop" }), "motion.loop": "pulse", "motion.loop.intensity": 45 } }),
						row({
							pad: [2.3, 2.3],
							delay: 0.25,
							behind: [shape({ name: "Bell circle", shape: "ellipse", width: "fill", height: "fill", look: { fill: "#ffffff", ...move({ enter: "spring", leave: "pop" }) } })],
							children: [shape({ name: "Bell", shape: "bell", width: 5.1, height: 5.1, look: { fill: "#e5202b", ...move({ enter: "spring", leave: "pop" }), "motion.loop": "tada" } })],
						}),
					],
				}),
			},
		],
	},
	{
		id: "social-follow",
		name: "Follow card",
		category: "Social",
		keywords: ["profile", "handle", "account", "button"],
		seconds: 5,
		layers: [
			{
				at: "bottom",
				item: row({
					gap: 3,
					pad: [3, 2.8],
					behind: [shape({ name: "Card", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fill: "#ffffff", cornerRadius: 56, ...move({ enter: "spring", leave: "sink" }) } })],
					children: [
						shape({ name: "Picture", shape: "ellipse", width: 8.4, height: 8.4, delay: 0.12, look: { fill: "#ff7a59", fill2: "#b14bff", gradient: true, gradientAngle: 135, ...move({ enter: "spring", leave: "sink" }) } }),
						column({
							gap: 2.2,
							align: "start",
							delay: 0.2,
							children: [
								text({ name: "Handle", text: "@studio.nord", size: 3.9, font: FONT.sans, weight: "bold", tracking: -1, color: INK, look: move({ enter: "nudge-right", leave: "fade" }) }),
								text({ name: "Line", text: "New films every week", size: 2.7, font: FONT.sans, weight: "500", color: "#6b7280", delay: 0.06, look: move({ enter: "nudge-right", leave: "fade" }) }),
							],
						}),
						text({ name: "Button", text: "Follow", size: 3.2, font: FONT.sans, weight: "bold", box: { color: "#111827", x: 85, y: 78, radius: 100 }, delay: 0.32, look: { ...move({ enter: "spring", leave: "sink" }), "motion.loop": "heartbeat", "motion.loop.intensity": 40 } }),
					],
				}),
			},
		],
	},
	{
		id: "social-like",
		name: "Like prompt",
		category: "Social",
		keywords: ["heart", "love", "engagement"],
		seconds: 4,
		layers: [
			{
				at: "bottom",
				item: row({
					gap: 3,
					children: [
						shape({ name: "Heart", shape: "heart", width: 9, height: 8.6, look: { fill: "#ff2d55", fill2: "#ff7a9c", gradient: true, gradientAngle: 0, ...move({ enter: "elastic", leave: "pop" }), "motion.loop": "heartbeat" } }),
						text({ name: "Text", text: "Tap if you agree", size: 5.6, font: FONT.round, weight: "bold", tracking: -1, delay: 0.15, look: { ...LIFT, "stroke.width": 0, ...animate({ enter: "word-pop" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "social-comment",
		name: "Comment bubble",
		category: "Social",
		keywords: ["chat", "question", "reply", "speech"],
		seconds: 4,
		layers: [
			{
				at: "bottom-left",
				item: column({
					pad: [4.2, 0],
					align: "start",
					behind: [shape({ name: "Bubble", shape: "speech-bubble", width: "fill", height: "fill", look: { fill: "#ffffff", cornerRadius: 46, tail: 12, tailSize: 20, "motion.in": "spring", "motion.out": "pop" } })],
					children: [
						space({ height: 4.2 }),
						text({ name: "Question", text: "What would you\ndo? Tell me below", size: 4.6, font: FONT.round, weight: "600", color: INK, leading: 1.3, delay: 0.2, look: animate({ enter: "words", leave: "fade", seconds: 0.9 }) }),
						space({ height: 7.6 }),
					],
				}),
			},
		],
	},
	{
		id: "social-link",
		name: "Link in bio",
		category: "Social",
		keywords: ["arrow", "shop", "url", "swipe"],
		seconds: 4,
		layers: [
			{
				at: "bottom",
				item: column({
					gap: 3,
					children: [
						shape({ name: "Arrow", shape: "arrow", width: 8, height: 7, look: { fill: "#c6ff3d", thickness: 7, head: 17, "transform.rotate": -90, "motion.in": "fade", "motion.out": "fade", "motion.loop": "bounce" } }),
						text({ name: "Text", text: "Link in bio", size: 5.2, font: FONT.grotesk, weight: "bold", tracking: -1, color: INK, box: { color: "#c6ff3d", x: 60, y: 60, radius: 24 }, delay: 0.1, look: move({ enter: "spring", leave: "pop" }) }),
					],
				}),
			},
		],
	},
	{
		id: "social-hook",
		name: "Hook line",
		category: "Social",
		keywords: ["caption", "tiktok", "reels", "shorts", "bold"],
		seconds: 3,
		layers: [
			{ at: "center", offset: [0, 0], widest: 0.86, item: text({ name: "Hook", text: "Nobody tells you this about editing", size: 11.5, font: FONT.wide, weight: "900", leading: 1.12, max: 105, look: { "stroke.width": 7, "stroke.color": "#0b0d12", "shadow.enabled": true, "shadow.opacity": 55, "shadow.distance": 4, "shadow.blur": 6, ...animate({ enter: "word-pop", leave: "fade", seconds: 0.9 }) } }) },
		],
	},
	{
		id: "social-label",
		name: "Caption labels",
		category: "Social",
		keywords: ["caption", "box", "tiktok", "story"],
		seconds: 3,
		layers: [
			{ at: "center", widest: 0.84, item: text({ name: "Caption", text: "POV: you finally\nfixed the audio", size: 6.6, font: FONT.sans, weight: "bold", tracking: -1, leading: 1.52, color: INK, box: { color: WHITE, x: 42, y: 40, radius: 22, perLine: true }, look: move({ enter: "pop", leave: "fade" }) }) },
		],
	},
	{
		id: "social-highlight",
		name: "Marker highlight",
		category: "Social",
		keywords: ["caption", "highlight", "tips", "yellow"],
		seconds: 4,
		layers: [
			{
				at: "left",
				widest: 0.86,
				item: column({
					gap: 3.6,
					children: [
						text({ name: "Lead-in", text: "Save this:", size: 6.4, font: FONT.round, weight: "600", look: { ...LIFT, ...animate({ enter: "fade-up", unit: "all" }) } }),
						text({ name: "Highlighted", text: "3 settings that\nchange everything", size: 9, font: FONT.round, weight: "800", tracking: -2, leading: 1.34, color: INK, box: { color: "#ffe14a", x: 22, y: 27, perLine: true }, delay: 0.25, look: animate({ enter: "wipe", leave: "fade", seconds: 0.9 }) }),
					],
				}),
			},
		],
	},
	{
		id: "social-steps",
		name: "Step counter",
		category: "Social",
		keywords: ["step", "how to", "recipe", "tutorial", "number"],
		seconds: 4,
		layers: [
			{
				at: "top-left",
				item: row({
					gap: 3.2,
					children: [
						text({ name: "Number", text: "1", size: 7.5, font: FONT.black, color: WHITE, box: { color: "#ff6b2c", x: 52, y: 52, radius: 26 }, look: move({ enter: "spring", leave: "pop" }) }),
						column({
							gap: 2.6,
							align: "start",
							delay: 0.15,
							children: [
								text({ name: "Step", text: "Step one", size: 2.9, font: FONT.sans, weight: "bold", caps: true, tracking: 12, color: "#ffc9ad", look: { ...LIFT, ...animate({ enter: "slide-in", unit: "all" }) } }),
								text({ name: "What to do", text: "Warm the pan first", size: 5.2, font: FONT.sans, weight: "bold", tracking: -1, delay: 0.08, look: { ...LIFT, ...animate({ enter: "slide-in", unit: "all" }) } }),
							],
						}),
					],
				}),
			},
		],
	},
	{
		id: "social-price",
		name: "Offer badge",
		category: "Social",
		keywords: ["sale", "discount", "shop", "burst", "promo"],
		seconds: 4,
		layers: [
			{
				at: "top-right",
				item: column({
					gap: 2.4,
					align: "center",
					pad: [7, 12.5],
					behind: [shape({ name: "Badge", shape: "burst", width: "fill", height: "fill", look: { fill: "#ff2e4d", points: 20, depth: 9, "motion.in": "spring", "motion.out": "pop", "motion.loop": "sway", "motion.loop.intensity": 50 } })],
					children: [
						text({ name: "Small", text: "Today only", size: 2.7, font: FONT.wide, weight: "bold", caps: true, tracking: 6, delay: 0.15, look: move({ enter: "pop", leave: "pop" }) }),
						text({ name: "Offer", text: "-30%", size: 9.4, font: FONT.black, tracking: -4, delay: 0.1, look: move({ enter: "pop", leave: "pop" }) }),
					],
				}),
			},
		],
	},
	{
		id: "social-versus",
		name: "This or that",
		category: "Social",
		keywords: ["poll", "compare", "before", "after", "versus"],
		seconds: 5,
		layers: [
			{
				at: "bottom",
				item: row({
					gap: 2.4,
					children: [
						text({ name: "First", text: "Before", size: 4.6, font: FONT.sans, weight: "bold", color: INK, box: { color: WHITE, x: 80, y: 66, radius: 100 }, look: move({ enter: "nudge-left", leave: "fade" }) }),
						shape({ name: "Arrow", shape: "arrow", width: 11, height: 5, delay: 0.2, look: { fill: "#ffffff", thickness: 5, head: 14, ...move({ enter: "draw-right", leave: "fade", seconds: 0.45 }) } }),
						text({ name: "Second", text: "After", size: 4.6, font: FONT.sans, weight: "bold", color: INK, box: { color: "#4ade80", x: 80, y: 66, radius: 100 }, delay: 0.4, look: move({ enter: "spring", leave: "fade" }) }),
					],
				}),
			},
		],
	},
];

export const quotes: TitleTemplate[] = [
	{
		id: "quote-editorial",
		name: "Editorial quote",
		category: "Quotes",
		keywords: ["quote", "serif", "author", "book"],
		seconds: 7,
		layers: [
			{
				at: "left",
				widest: 0.86,
				item: column({
					gap: 5.4,
					children: [
						text({ name: "Quote mark", text: "\u201C", size: 30, font: FONT.serif, weight: "bold", color: "#e0a458", leading: 0.62, look: { ...LIFT, ...move({ enter: "rise", leave: "fade" }) } }),
						// The mark only fills the top of its line.
						space({ height: -17 }),
						text({ name: "Quote", text: "We shape our tools, and then our tools shape us.", size: 9.4, font: FONT.serif, weight: "500", leading: 1.26, max: 118, delay: 0.3, look: { ...LIFT, ...animate({ enter: "blur", leave: "fade", unit: "word", seconds: 1.8 }) } }),
						row({
							gap: 2.4,
							delay: 1.3,
							children: [
								shape({ name: "Dash", shape: "rectangle", width: 7, height: 0.22, look: { fill: "#e0a458", ...move({ enter: "draw-right", leave: "fade", seconds: 0.5 }) } }),
								text({ name: "Author", text: "John Culkin", size: 3.1, font: FONT.sans, weight: "500", color: "#efe6d8", delay: 0.2, look: { ...LIFT, ...animate({ enter: "fade", leave: "fade" }) } }),
							],
						}),
					],
				}),
			},
		],
	},
	{
		id: "quote-centered",
		name: "Centered italic",
		category: "Quotes",
		keywords: ["quote", "poem", "elegant", "lyrics"],
		seconds: 7,
		layers: [
			{
				at: "center",
				item: column({
					gap: 6,
					children: [
						shape({ name: "Top rule", shape: "rectangle", width: 16, height: 0.2, look: { fill: "#ffffff", ...move({ enter: "draw-out", seconds: 0.9 }) } }),
						text({ name: "Quote", text: "And suddenly you know:\nit's time to start something new.", size: 7.4, font: FONT.serif, italic: true, leading: 1.45, max: 120, delay: 0.35, look: { ...LIFT, ...animate({ enter: "soft-focus", leave: "fade", unit: "line", seconds: 1.8 }) } }),
						shape({ name: "Bottom rule", shape: "rectangle", width: 16, height: 0.2, look: { fill: "#ffffff", ...move({ enter: "draw-out", seconds: 0.9 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "quote-card",
		name: "Paper card",
		category: "Quotes",
		keywords: ["quote", "testimonial", "review", "customer"],
		seconds: 6,
		layers: [
			{
				at: "center",
				widest: 0.82,
				item: column({
					gap: 4.6,
					align: "start",
					pad: [7, 7],
					behind: [shape({ name: "Card", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fill: "#f6f3ec", cornerRadius: 12, ...move({ enter: "rise", leave: "sink", seconds: 0.8 }) } })],
					children: [
						text({ name: "Stars", text: "★★★★★", size: 3.8, font: "Arial", color: "#e59a1c", tracking: 10, delay: 0.35, look: animate({ enter: "pop", leave: "fade", unit: "char" }) }),
						text({ name: "Review", text: "It paid for itself in the first week. I can't imagine going back.", size: 6, font: FONT.serif, weight: "500", color: "#1d1b17", leading: 1.36, max: 88, delay: 0.3, look: animate({ enter: "fade-up", leave: "fade", unit: "line" }) }),
						text({ name: "Customer", text: "Lena Fischer, bakery owner", size: 2.9, font: FONT.sans, weight: "600", color: "#7a7262", delay: 0.6, look: animate({ enter: "fade", leave: "fade" }) }),
					],
				}),
			},
		],
	},
	{
		id: "quote-highlight",
		name: "Bold statement",
		category: "Quotes",
		keywords: ["quote", "highlight", "news", "speech"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				widest: 0.88,
				item: column({
					gap: 3.4,
					children: [
						text({ name: "Statement", text: "“We did not come\nthis far to only\ncome this far.”", size: 8.6, font: FONT.condensed, weight: "800", caps: true, leading: 1.26, color: WHITE, box: { color: "#e11d2e", x: 24, y: 22, perLine: true }, look: animate({ enter: "wipe", seconds: 1 }) }),
						text({ name: "Speaker", text: "Coach Daniels, before the final", size: 3.2, font: FONT.sans, weight: "600", delay: 0.6, look: { ...LIFT, ...animate({ enter: "fade", leave: "fade" }) } }),
					],
				}),
			},
		],
	},
];

export const minimal: TitleTemplate[] = [
	{
		id: "minimal-quiet",
		name: "Quiet",
		category: "Minimal",
		keywords: ["simple", "small", "calm"],
		seconds: 4,
		layers: [{ at: "center", item: text({ name: "Title", text: "less, but better", size: 6.4, font: FONT.sans, weight: "500", tracking: -1, look: { ...LIFT, ...animate({ enter: "blur", leave: "blur", unit: "word", seconds: 1.2 }) } }) }],
	},
	{
		id: "minimal-corner",
		name: "Corner note",
		category: "Minimal",
		keywords: ["small", "caption", "date", "time"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 2.4,
					children: [
						text({ name: "Title", text: "Morning ferry", size: 3.4, font: FONT.sans, weight: "600", look: { ...LIFT, ...animate({ enter: "fade-up", leave: "fade", unit: "all" }) } }),
						text({ name: "Detail", text: "06:42, platform B", size: 2.7, font: FONT.sans, color: "#d3d9e3", delay: 0.15, look: { ...LIFT, ...animate({ enter: "fade-up", leave: "fade", unit: "all" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "minimal-rule",
		name: "Between lines",
		category: "Minimal",
		keywords: ["divider", "elegant", "wedding"],
		seconds: 4,
		layers: [
			{
				at: "center",
				item: row({
					gap: 4,
					children: [
						shape({ name: "Left line", shape: "rectangle", width: 16, height: 0.2, look: { fill: "#ffffff", ...move({ enter: "draw-left", seconds: 0.7 }) } }),
						text({ name: "Title", text: "Part two", size: 4.8, font: FONT.wide, weight: "500", caps: true, tracking: 30, look: { ...LIFT, ...animate({ enter: "tracking", leave: "fade", seconds: 1.1 }) } }),
						shape({ name: "Right line", shape: "rectangle", width: 16, height: 0.2, look: { fill: "#ffffff", ...move({ enter: "draw-right", seconds: 0.7 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "minimal-typewriter",
		name: "Typewriter",
		category: "Minimal",
		keywords: ["code", "terminal", "mono", "typing"],
		seconds: 5,
		layers: [{ at: "center", item: text({ name: "Text", text: "It started with a phone call.", size: 5.4, font: FONT.mono, leading: 1.4, look: { ...LIFT, ...animate({ enter: "typewriter", leave: "fade", seconds: 2 }) } }) }],
	},
	{
		id: "minimal-frame",
		name: "Thin frame",
		category: "Minimal",
		keywords: ["border", "box", "fashion", "brand"],
		seconds: 5,
		layers: [
			{
				at: "center",
				item: column({
					gap: 4,
					pad: [9, 7.5],
					behind: [shape({ name: "Frame", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fillEnabled: false, stroke: "#ffffff", strokeWidth: shapeUnits(0.3), strokeAlign: "inside", cornerRadius: 0, ...move({ enter: "draw-out", seconds: 0.9 }) } })],
					children: [
						text({ name: "Title", text: "Atelier Noma", size: 7.6, font: FONT.serif, weight: "500", delay: 0.45, look: { ...LIFT, ...animate({ enter: "letters-fade", leave: "fade" }) } }),
						text({ name: "Subtitle", text: "Autumn collection", size: 2.5, font: FONT.wide, weight: "500", caps: true, tracking: 32, delay: 0.8, look: { ...LIFT, ...animate({ enter: "fade", leave: "fade" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "minimal-underline",
		name: "Drawn underline",
		category: "Minimal",
		keywords: ["underline", "emphasis", "simple"],
		seconds: 4,
		layers: [
			{
				at: "center",
				item: column({
					gap: 3.2,
					children: [
						text({ name: "Title", text: "Worth the wait", size: 9, font: FONT.grotesk, weight: "bold", tracking: -3, look: { ...LIFT, ...animate({ enter: "mask-up", unit: "word" }) } }),
						shape({ name: "Underline", shape: "rounded-rectangle", width: "fill", height: 1, delay: 0.45, look: { fill: "#ff7a45", cornerRadius: 100, ...move({ enter: "draw-right", leave: "draw-left", seconds: 0.55 }) } }),
					],
				}),
			},
		],
	},
];
