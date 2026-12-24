import { animate, column, move, row, shape, shapeUnits, space, text, type Layer, type TitleTemplate } from "../spec";
import { FONT, INK, LIFT, PAPER, SOFT, WHITE } from "./palette";

const backdrop = (look: Record<string, string | number | boolean>): Layer => ({
	at: "center",
	bleed: true,
	item: shape({ name: "Background", shape: "rectangle", width: "fill", height: "fill", look }),
});

export const chapters: TitleTemplate[] = [
	{
		id: "chapter-number",
		name: "Big number",
		category: "Chapters",
		keywords: ["chapter", "section", "part", "list"],
		seconds: 4,
		layers: [
			{
				at: "left",
				item: row({
					gap: 5,
					folds: true,
					children: [
						text({ name: "Number", text: "01", size: 38, font: FONT.poster, leading: 1, color: "#ff5c39", fit: "shrink", look: { ...LIFT, ...animate({ enter: "mask-up", unit: "char", seconds: 0.9 }) } }),
						column({
							gap: 4,
							align: "start",
							delay: 0.3,
							children: [
								text({ name: "Kicker", text: "Chapter one", size: 3, font: FONT.wide, weight: "600", caps: true, tracking: 20, color: SOFT, look: { ...LIFT, ...animate({ enter: "slide-in", unit: "all" }) } }),
								text({ name: "Title", text: "Where it\nall began", size: 10.5, font: FONT.wide, weight: "800", tracking: -2, leading: 1.08, delay: 0.08, look: { ...LIFT, ...animate({ enter: "slide-in", unit: "line" }) } }),
							],
						}),
					],
				}),
			},
		],
	},
	{
		id: "chapter-solid",
		name: "Title page",
		category: "Chapters",
		keywords: ["chapter", "book", "documentary", "background"],
		seconds: 5,
		solid: true,
		layers: [
			backdrop({ fill: "#12161f", fill2: "#1e2636", gradient: true, gradientAngle: 180, ...move({ enter: "fade", seconds: 0.5 }) }),
			{
				at: "center",
				item: column({
					gap: 5.6,
					children: [
						text({ name: "Kicker", text: "Chapter three", size: 2.9, font: FONT.wide, weight: "500", caps: true, tracking: 30, color: "#d9b36c", delay: 0.3, look: animate({ enter: "tracking", leave: "fade" }) }),
						text({ name: "Title", text: "The long way home", size: 13, font: FONT.serif, weight: "500", color: PAPER, leading: 1.14, delay: 0.45, look: animate({ enter: "mask-up", leave: "fade", unit: "word", seconds: 1.2 }) }),
						shape({ name: "Ornament", shape: "rectangle", width: 9, height: 0.25, delay: 0.9, look: { fill: "#d9b36c", ...move({ enter: "draw-out", leave: "fade", seconds: 0.7 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "chapter-split",
		name: "Split panel",
		category: "Chapters",
		keywords: ["chapter", "panel", "course", "lesson"],
		seconds: 4,
		layers: [
			{
				at: "left",
				bleed: true,
				item: column({
					align: "start",
					behind: [shape({ name: "Panel", shape: "slanted-box", width: "fill", height: "fill", look: { fill: "#0d5bff", slant: 14, slantEnds: "right", ...move({ enter: "slide-right", leave: "slide-left", seconds: 0.6 }) } })],
					children: [space({ width: 92, height: 100 })],
				}),
			},
			{
				at: "left",
				widest: 0.42,
				item: column({
					gap: 4.6,
					delay: 0.35,
					children: [
						text({ name: "Lesson", text: "Lesson 4", size: 3.3, font: FONT.sans, weight: "600", color: "#cfdcff", look: animate({ enter: "fade-up", unit: "all" }) }),
						text({ name: "Title", text: "Light before colour", size: 11.5, font: FONT.sans, weight: "800", tracking: -4, leading: 1.05, max: 66, delay: 0.06, look: animate({ enter: "mask-lines" }) }),
					],
				}),
			},
		],
		tall: [
			{ at: "bottom", bleed: true, item: shape({ name: "Panel", shape: "rectangle", width: "fill", height: 74, look: { fill: "#0d5bff", ...move({ enter: "slide-up", leave: "slide-down", seconds: 0.6 }) } }) },
			{
				at: "bottom-left",
				item: column({
					gap: 4.6,
					delay: 0.35,
					children: [
						text({ name: "Lesson", text: "Lesson 4", size: 3.8, font: FONT.sans, weight: "600", color: "#cfdcff", look: animate({ enter: "fade-up", unit: "all" }) }),
						text({ name: "Title", text: "Light before colour", size: 13, font: FONT.sans, weight: "800", tracking: -4, leading: 1.05, delay: 0.06, look: animate({ enter: "mask-lines" }) }),
					],
				}),
			},
		],
	},
	{
		id: "chapter-progress",
		name: "Progress",
		category: "Chapters",
		keywords: ["chapter", "bar", "step", "listicle"],
		seconds: 4,
		layers: [
			{
				at: "top-left",
				item: column({
					gap: 3,
					children: [
						row({
							gap: 2.6,
							children: [
								text({ name: "Count", text: "2 of 5", size: 3.2, font: FONT.sans, weight: "bold", color: INK, box: { color: WHITE, x: 55, y: 50, radius: 100 }, look: move({ enter: "pop", leave: "fade" }) }),
								text({ name: "Title", text: "Set the white balance", size: 4.4, font: FONT.sans, weight: "bold", tracking: -1, delay: 0.12, look: { ...LIFT, ...animate({ enter: "slide-in", unit: "all" }) } }),
							],
						}),
						shape({ name: "Progress", shape: "progress-bar", width: 74, height: 1.1, delay: 0.1, look: { progress: 40, fill: "#ffffff", track: "rgba(255,255,255,0.3)", ...move({ enter: "draw-right", leave: "fade", seconds: 0.6 }) } }),
					],
				}),
			},
		],
	},
	{
		id: "chapter-silent",
		name: "Silent film card",
		category: "Chapters",
		keywords: ["vintage", "old", "movie", "intertitle"],
		seconds: 5,
		solid: true,
		layers: [
			backdrop({ fill: "#0e0c0a", "motion.in": "none" }),
			{ at: "center", bleed: true, item: column({ pad: [6, 6], behind: [shape({ name: "Frame", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fillEnabled: false, stroke: "#d8cbb0", strokeWidth: shapeUnits(0.45), strokeAlign: "inside", cornerRadius: 6, opacity: 0.8, "motion.loop": "handheld", "motion.loop.intensity": 20 } })], children: [space({ width: 156, height: 78 })] }) },
			{ at: "center", widest: 0.72, item: text({ name: "Text", text: "Meanwhile, on the other side of town…", size: 9, font: FONT.serif, italic: true, color: "#efe6d2", leading: 1.4, look: { ...animate({ enter: "fade", leave: "fade", seconds: 0.8 }), "motion.loop": "handheld", "motion.loop.intensity": 25 } }) },
		],
		tall: [
			backdrop({ fill: "#0e0c0a" }),
			{ at: "center", bleed: true, item: column({ pad: [5, 5], behind: [shape({ name: "Frame", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fillEnabled: false, stroke: "#d8cbb0", strokeWidth: shapeUnits(0.45), strokeAlign: "inside", cornerRadius: 6, opacity: 0.8 } })], children: [space({ width: 80, height: 112 })] }) },
			{ at: "center", widest: 0.72, item: text({ name: "Text", text: "Meanwhile, on the other side of town…", size: 9, font: FONT.serif, italic: true, color: "#efe6d2", leading: 1.4, look: { ...animate({ enter: "fade", leave: "fade", seconds: 0.8 }), "motion.loop": "handheld", "motion.loop.intensity": 25 } }) },
		],
	},
];

const COUNT = { font: FONT.poster, caps: true, leading: 1, fit: "shrink" } as const;

export const countdowns: TitleTemplate[] = [
	{
		id: "countdown-ring",
		name: "Ring countdown",
		category: "Countdown",
		keywords: ["timer", "3 2 1", "circle", "start"],
		seconds: 3,
		poster: 0.45,
		layers: [
			{ at: "center", item: shape({ name: "Ring", shape: "ring", width: 46, height: 46, look: { fill: "#38e1ff", fill2: "#7a5cff", gradient: true, thickness: shapeUnits(2.2), run: "empty", track: "rgba(255,255,255,0.16)", trackEnabled: true, "motion.in": "pop", "motion.in.duration": 0.3 } }) },
			...["3", "2", "1"].map((digit, index): Layer => ({ at: "center", item: text({ name: digit, text: digit, size: 24, font: FONT.wide, weight: "800", leading: 1, delay: index, hold: 1, look: { ...LIFT, ...move({ enter: "punch", leave: "fade" }), "motion.out.duration": 0.18 } }) })),
		],
	},
	{
		id: "countdown-slam",
		name: "Slam countdown",
		category: "Countdown",
		keywords: ["timer", "3 2 1 go", "hype", "race"],
		seconds: 4,
		poster: 0.55,
		layers: [
			...["3", "2", "1"].map((digit, index): Layer => ({ at: "center", item: text({ name: digit, text: digit, size: 78, color: WHITE, delay: index, hold: 1, ...COUNT, look: { ...LIFT, ...move({ enter: "zoom-out", leave: "fade" }), "motion.in.duration": 0.32, "motion.out.duration": 0.15, "motion.loop": "ken-burns-in", "motion.loop.intensity": 60 } }) })),
			{ at: "center", item: text({ name: "Go", text: "Go!", size: 70, color: "#c6ff3d", delay: 3, ...COUNT, look: { ...LIFT, ...move({ enter: "punch", leave: "fade" }), "motion.loop": "shake", "motion.loop.intensity": 50 } }) },
		],
	},
	{
		id: "countdown-film",
		name: "Film leader",
		category: "Countdown",
		keywords: ["vintage", "cinema", "old", "reel", "timer"],
		seconds: 3,
		poster: 0.35,
		solid: true,
		layers: [
			backdrop({ fill: "#cfc8b8" }),
			{ at: "center", bleed: true, item: shape({ name: "Across", shape: "rectangle", width: "fill", height: 0.35, look: { fill: "#2a2723" } }) },
			{ at: "center", bleed: true, item: shape({ name: "Down", shape: "rectangle", width: 0.35, height: "fill", look: { fill: "#2a2723" } }) },
			...[0, 1, 2].map((second): Layer => ({ at: "center", item: shape({ name: "Sweep", shape: "ring", width: 74, height: 74, delay: second, hold: 1, look: { fill: "rgba(42,39,35,0.32)", thickness: 190, run: "fill", roundEnds: false, trackEnabled: false } }) })),
			{ at: "center", item: shape({ name: "Outer circle", shape: "ring", width: 74, height: 74, look: { fill: "#2a2723", thickness: shapeUnits(0.55) } }) },
			{ at: "center", item: shape({ name: "Inner circle", shape: "ring", width: 66, height: 66, look: { fill: "#2a2723", thickness: shapeUnits(0.55) } }) },
			...["3", "2", "1"].map((digit, index): Layer => ({ at: "center", item: text({ name: digit, text: digit, size: 44, font: FONT.wide, weight: "bold", leading: 1, color: "#1c1a17", delay: index, hold: 1, look: { "motion.loop": "handheld", "motion.loop.intensity": 30 } }) })),
		],
	},
];

export const endCards: TitleTemplate[] = [
	{
		id: "end-watch-next",
		name: "Watch next",
		category: "End cards",
		keywords: ["outro", "end screen", "thanks", "video"],
		seconds: 8,
		solid: true,
		layers: [
			backdrop({ fill: "#0e1118", fill2: "#1b2233", gradient: true, gradientAngle: 160, ...move({ enter: "fade", seconds: 0.4 }) }),
			{
				at: "center",
				item: column({
					gap: 8,
					children: [
						text({ name: "Thanks", text: "Thanks for watching", size: 8.6, font: FONT.sans, weight: "800", tracking: -3, delay: 0.2, look: animate({ enter: "fade-up", leave: "fade" }) }),
						row({
							gap: 6,
							folds: true,
							children: [
								column({
									gap: 3.4,
									align: "start",
									delay: 0.45,
									children: [
										shape({ name: "Next video", shape: "rounded-rectangle", width: 64, height: 36, look: { fill: "#232b3d", stroke: "#4b5a7a", strokeWidth: shapeUnits(0.3), strokeAlign: "inside", cornerRadius: 12, ...move({ enter: "rise", leave: "fade" }) } }),
										text({ name: "Next label", text: "Up next", size: 3.2, font: FONT.sans, weight: "600", color: SOFT, delay: 0.1, look: animate({ enter: "fade", leave: "fade" }) }),
									],
								}),
								column({
									gap: 3.4,
									align: "start",
									delay: 0.6,
									children: [
										shape({ name: "Best video", shape: "rounded-rectangle", width: 64, height: 36, look: { fill: "#232b3d", stroke: "#4b5a7a", strokeWidth: shapeUnits(0.3), strokeAlign: "inside", cornerRadius: 12, ...move({ enter: "rise", leave: "fade" }) } }),
										text({ name: "Best label", text: "Most watched", size: 3.2, font: FONT.sans, weight: "600", color: SOFT, delay: 0.1, look: animate({ enter: "fade", leave: "fade" }) }),
									],
								}),
							],
						}),
					],
				}),
			},
		],
	},
	{
		id: "end-goodbye",
		name: "See you soon",
		category: "End cards",
		keywords: ["outro", "goodbye", "warm", "color"],
		seconds: 5,
		solid: true,
		layers: [
			backdrop({ fill: "#ff6a3d", fill2: "#ff3d81", gradient: true, gradientAngle: 135, ...move({ enter: "slide-up", leave: "fade", seconds: 0.7 }) }),
			{
				at: "center",
				item: column({
					gap: 6,
					children: [
						text({ name: "Goodbye", text: "See you\nnext week", size: 19, font: FONT.black, tracking: -4, leading: 0.98, delay: 0.35, look: animate({ enter: "mask-lines", seconds: 1 }) }),
						text({ name: "Handle", text: "@yourchannel", size: 3.8, font: FONT.sans, weight: "600", color: "#fff1ea", delay: 0.85, look: animate({ enter: "fade-up", leave: "fade", unit: "all" }) }),
					],
				}),
			},
		],
	},
	{
		id: "end-brand",
		name: "Brand sign-off",
		category: "End cards",
		keywords: ["outro", "logo", "website", "company"],
		seconds: 5,
		solid: true,
		layers: [
			backdrop({ fill: PAPER, ...move({ enter: "fade", seconds: 0.5 }) }),
			{
				at: "center",
				item: column({
					gap: 5.6,
					children: [
						text({ name: "Brand", text: "Fieldnotes", size: 14, font: FONT.serif, weight: "600", color: "#1b1a17", tracking: -2, delay: 0.3, look: animate({ enter: "mask-letters", leave: "fade", seconds: 1.1 }) }),
						shape({ name: "Rule", shape: "rectangle", width: 10, height: 0.28, delay: 0.7, look: { fill: "#c2542d", ...move({ enter: "draw-out", leave: "fade", seconds: 0.6 }) } }),
						text({ name: "Website", text: "yourwebsite.com", size: 3.3, font: FONT.sans, weight: "500", color: "#5e584c", delay: 0.85, look: animate({ enter: "fade", leave: "fade" }) }),
					],
				}),
			},
		],
	},
	{
		id: "end-schedule",
		name: "Upload schedule",
		category: "End cards",
		keywords: ["outro", "calendar", "days", "new videos"],
		seconds: 5,
		solid: true,
		layers: [
			backdrop({ fill: "#101014", ...move({ enter: "fade", seconds: 0.4 }) }),
			{
				at: "left",
				item: column({
					gap: 7,
					children: [
						text({ name: "Title", text: "New videos\nevery week", size: 14.5, font: FONT.grotesk, weight: "bold", tracking: -4, leading: 1.06, delay: 0.2, look: animate({ enter: "mask-lines", leave: "fade" }) }),
						row({
							gap: 2.2,
							folds: true,
							delay: 0.6,
							children: [
								text({ name: "Day one", text: "Tuesday", size: 4.2, font: FONT.grotesk, weight: "bold", color: INK, box: { color: "#c6ff3d", x: 62, y: 62, radius: 100 }, look: move({ enter: "spring", leave: "fade" }) }),
								text({ name: "Day two", text: "Friday", size: 4.2, font: FONT.grotesk, weight: "bold", color: INK, box: { color: "#c6ff3d", x: 62, y: 62, radius: 100 }, delay: 0.12, look: move({ enter: "spring", leave: "fade" }) }),
								text({ name: "Time", text: "18:00", size: 4.2, font: FONT.grotesk, weight: "bold", color: "#c6ff3d", box: { color: "#26282f", x: 62, y: 62, radius: 100 }, delay: 0.24, look: move({ enter: "spring", leave: "fade" }) }),
							],
						}),
					],
				}),
			},
		],
	},
];

export const credits: TitleTemplate[] = [
	{
		id: "credits-roll",
		name: "Credits roll",
		category: "Credits",
		keywords: ["end credits", "scroll", "film", "cast"],
		seconds: 14,
		poster: 6.4,
		layers: [
			{
				at: "center",
				item: text({
					name: "Credits",
					text: "Directed by\nAna Reyes\n\nWritten by\nTheo Park\n\nCinematography\nIngrid Solberg\n\nEdited by\nMalik Johnson\n\nOriginal score\nYuki Tanaka\n\nWith\nClara Moreau\nBen Achebe\nSofia Lind",
					size: 4.4,
					font: FONT.sans,
					weight: "500",
					leading: 1.6,
					fit: "free", look: { ...LIFT, "motion.loop": "roll-up" },
				}),
			},
		],
	},
	{
		id: "credits-columns",
		name: "Two-column roll",
		category: "Credits",
		keywords: ["end credits", "scroll", "cast", "roles"],
		seconds: 14,
		poster: 6.6,
		layers: [
			{
				at: "center",
				item: row({
					gap: 4,
					children: [
						text({ name: "Roles", text: "Director\nWriter\nProducer\nCamera\nSound\nEditor\nColour\nMusic\nCatering", size: 3.7, font: FONT.sans, align: "right", color: "#a9b2c2", leading: 1.95, fit: "free", look: { ...LIFT, "motion.loop": "roll-up" } }),
						text({ name: "Names", text: "Ana Reyes\nTheo Park\nNora Haddad\nIngrid Solberg\nPetr Novak\nMalik Johnson\nLucia Ferro\nYuki Tanaka\nCasa Verde", size: 3.7, font: FONT.sans, weight: "600", leading: 1.95, fit: "free", look: { ...LIFT, "motion.loop": "roll-up" } }),
					],
				}),
			},
		],
	},
	{
		id: "credits-card",
		name: "Credit card",
		category: "Credits",
		keywords: ["opening credits", "director", "single"],
		seconds: 4,
		layers: [
			{
				at: "bottom-right",
				item: column({
					gap: 3,
					children: [
						text({ name: "Role", text: "Directed by", size: 2.7, font: FONT.sans, weight: "500", color: "#d3d9e3", look: { ...LIFT, ...animate({ enter: "fade", leave: "fade", seconds: 0.8 }) } }),
						text({ name: "Name", text: "Ana Reyes", size: 6, font: FONT.wide, weight: "500", caps: true, tracking: 14, delay: 0.2, look: { ...LIFT, ...animate({ enter: "tracking", leave: "fade", seconds: 1.4 }) } }),
					],
				}),
			},
		],
	},
];
