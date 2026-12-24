import { animate, column, move, row, shape, shapeUnits, space, text, type TitleTemplate } from "../spec";
import { FONT, INK, LIFT, SOFT, WHITE } from "./palette";

export const lowerThirds: TitleTemplate[] = [
	{
		id: "lower-accent",
		name: "Accent bar",
		category: "Lower thirds",
		keywords: ["name", "clean", "interview", "corporate"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: row({
					gap: 2.6,
					children: [
						shape({ name: "Bar", shape: "rectangle", width: 0.75, height: "fill", look: { fill: "#3ddc97", ...move({ enter: "draw-down", seconds: 0.5 }) } }),
						column({
							gap: 3,
							pad: [0, 0.6],
							align: "start",
							delay: 0.2,
							children: [
								text({ name: "Name", text: "Maya Lindqvist", size: 6, font: FONT.sans, weight: "bold", tracking: -1, look: { ...LIFT, ...animate({ enter: "mask-up", unit: "line" }) } }),
								text({ name: "Role", text: "Marine biologist", size: 3.3, font: FONT.sans, weight: "500", color: SOFT, delay: 0.12, look: { ...LIFT, ...animate({ enter: "mask-up", unit: "line" }) } }),
							],
						}),
					],
				}),
			},
		],
	},
	{
		id: "lower-boxes",
		name: "Two boxes",
		category: "Lower thirds",
		keywords: ["name", "box", "bold", "vlog"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 0,
					children: [
						text({ name: "Name", text: "Jonas Weber", size: 5.6, font: FONT.wide, weight: "800", color: INK, box: { color: WHITE, x: 48, y: 46 }, look: animate({ enter: "wipe", seconds: 0.8 }) }),
						text({ name: "Role", text: "Head of design", size: 3.1, font: FONT.wide, weight: "600", color: WHITE, box: { color: "#5b3df5", x: 87, y: 66 }, delay: 0.18, look: animate({ enter: "wipe", seconds: 0.8 }) }),
					],
				}),
			},
		],
	},
	{
		id: "lower-line",
		name: "Hairline",
		category: "Lower thirds",
		keywords: ["name", "thin", "elegant", "documentary"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 2.5,
					children: [
						text({ name: "Name", text: "Eleanor Vance", size: 5.6, font: FONT.sans, weight: "300", look: { ...LIFT, ...animate({ enter: "mask-up", unit: "line", seconds: 0.8 }) }, delay: 0.3 }),
						shape({ name: "Line", shape: "rectangle", width: 44, height: 0.2, look: { fill: "#ffffff", ...move({ enter: "draw-right", seconds: 0.7 }) } }),
						text({ name: "Role", text: "Architect, Studio Vance", size: 2.6, font: FONT.sans, weight: "500", caps: true, tracking: 14, color: SOFT, look: { ...LIFT, ...animate({ enter: "mask-down", unit: "line", seconds: 0.8 }) }, delay: 0.4 }),
					],
				}),
			},
		],
	},
	{
		id: "lower-fade",
		name: "Documentary fade",
		category: "Lower thirds",
		keywords: ["name", "gradient", "scrim", "documentary"],
		seconds: 5,
		layers: [
			{ at: "bottom", bleed: true, item: shape({ name: "Shade", shape: "rectangle", width: "fill", height: 46, look: { fill: "rgba(0,0,0,0)", fill2: "rgba(0,0,0,0.78)", gradient: true, gradientAngle: 180, ...move({ enter: "fade", seconds: 0.8 }) } }) },
			{
				at: "bottom-left",
				item: column({
					gap: 3,
					children: [
						text({ name: "Name", text: "Samuel Okafor", size: 6.4, font: FONT.serif, weight: "600", delay: 0.2, look: animate({ enter: "fade-up", unit: "all", seconds: 0.9 }) }),
						text({ name: "Role", text: "Lighthouse keeper since 1982", size: 3.2, font: FONT.sans, color: "#d8dde6", delay: 0.4, look: animate({ enter: "fade-up", unit: "all", seconds: 0.9 }) }),
					],
				}),
			},
		],
	},
	{
		id: "lower-card",
		name: "Profile card",
		category: "Lower thirds",
		keywords: ["name", "avatar", "rounded", "podcast", "guest"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: row({
					gap: 3,
					pad: [2.6, 2.4],
					behind: [shape({ name: "Card", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fill: "#12151d", cornerRadius: 100, ...move({ enter: "spring", leave: "sink" }) } })],
					children: [
						text({ name: "Initials", text: "PN", size: 4, font: FONT.sans, weight: "bold", color: "#2a1204", box: { color: "#ff9d5c", x: 72, y: 95, radius: 100 }, delay: 0.12, look: move({ enter: "spring", leave: "sink" }) }),
						column({
							gap: 2.3,
							align: "start",
							pad: [0, 0],
							delay: 0.22,
							children: [
								text({ name: "Name", text: "Priya Nair", size: 4.3, font: FONT.sans, weight: "bold", tracking: -1, look: { ...animate({ enter: "fade-up", leave: "fade", unit: "all" }) } }),
								text({ name: "Handle", text: "Host, The Long Run", size: 2.8, font: FONT.sans, weight: "500", color: "#9aa3b5", delay: 0.08, look: animate({ enter: "fade-up", leave: "fade", unit: "all" }) }),
							],
						}),
						space({ width: 1.2 }),
					],
				}),
			},
		],
	},
	{
		id: "lower-sport",
		name: "Sport slant",
		category: "Lower thirds",
		keywords: ["name", "slanted", "sports", "player", "broadcast"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 0,
					align: "start",
					children: [
						row({
							pad: [4.6, 2.5],
							behind: [shape({ name: "Red panel", shape: "slanted-box", width: "fill", height: "fill", look: { fill: "#e11d2e", slant: 30, ...move({ enter: "draw-right", seconds: 0.45 }) } })],
							children: [text({ name: "Name", text: "Marcus Bell", size: 7.4, font: FONT.condensed, weight: "800", italic: true, caps: true, delay: 0.18, look: animate({ enter: "skew", unit: "all" }) })],
						}),
						row({
							pad: [4.2, 1.7],
							delay: 0.12,
							behind: [shape({ name: "Dark panel", shape: "slanted-box", width: "fill", height: "fill", look: { fill: "#0f1219", slant: 30, ...move({ enter: "draw-right", seconds: 0.45 }) } })],
							children: [text({ name: "Team", text: "No. 23   Point guard", size: 3.7, font: FONT.condensed, weight: "600", italic: true, caps: true, tracking: 3, color: "#dfe4ee", delay: 0.18, look: animate({ enter: "skew", unit: "all" }) })],
						}),
					],
				}),
			},
		],
	},
	{
		id: "lower-topic",
		name: "Topic tag",
		category: "Lower thirds",
		keywords: ["topic", "subject", "talk", "webinar"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 2.6,
					children: [
						text({ name: "Tag", text: "Today's topic", size: 2.6, font: FONT.sans, weight: "bold", caps: true, tracking: 10, color: INK, box: { color: "#7ee0ff", x: 70, y: 60, radius: 30 }, look: animate({ enter: "wipe" }) }),
						text({ name: "Topic", text: "Designing for the first ten seconds", size: 5.4, font: FONT.sans, weight: "bold", tracking: -1, leading: 1.35, max: 88, box: { color: "#10131b", x: 45, y: 48, radius: 8 }, delay: 0.15, look: animate({ enter: "wipe", leave: "wipe", seconds: 0.9 }) }),
					],
				}),
			},
		],
	},
	{
		id: "lower-location",
		name: "Location pin",
		category: "Lower thirds",
		keywords: ["place", "travel", "where", "tag"],
		seconds: 4,
		layers: [
			{
				at: "top-left",
				item: row({
					gap: 2.6,
					children: [
						shape({ name: "Pin", shape: "ring", width: 3.6, height: 3.6, look: { fill: "#ff5c5c", thickness: 150, "motion.in": "pop", "motion.out": "pop", "motion.loop": "pulse" } }),
						text({ name: "Place", text: "Reykjavik, Iceland", size: 4, font: FONT.wide, weight: "600", delay: 0.12, look: { ...LIFT, ...animate({ enter: "slide-in", unit: "all" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "lower-signature",
		name: "Signature",
		category: "Lower thirds",
		keywords: ["name", "handwritten", "wedding", "personal"],
		seconds: 5,
		layers: [
			{
				at: "bottom",
				item: column({
					gap: 3.4,
					children: [
						text({ name: "Name", text: "Clara & Tom", size: 11.5, font: FONT.serif, weight: "normal", italic: true, look: { ...LIFT, ...animate({ enter: "wipe", leave: "fade", seconds: 1.2 }) } }),
						text({ name: "Date", text: "June 21, Lake Como", size: 2.6, font: FONT.wide, weight: "500", caps: true, tracking: 28, color: "#efe3d0", delay: 0.6, look: { ...LIFT, ...animate({ enter: "tracking", leave: "fade" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "lower-right",
		name: "Opposite side",
		category: "Lower thirds",
		keywords: ["name", "right", "guest", "second speaker"],
		seconds: 5,
		layers: [
			{
				at: "bottom-right",
				item: column({
					gap: 2.8,
					children: [
						text({ name: "Name", text: "Dr. Hanna Kowalski", size: 5.6, font: FONT.grotesk, weight: "bold", tracking: -1, look: { ...LIFT, ...animate({ enter: "blur", unit: "word", order: "backward" }) } }),
						shape({ name: "Accent", shape: "rounded-rectangle", width: 9, height: 0.8, delay: 0.2, look: { fill: "#ffb020", cornerRadius: 100, ...move({ enter: "draw-left", seconds: 0.5 }) } }),
						text({ name: "Role", text: "Sleep researcher", size: 3.1, font: FONT.grotesk, weight: "500", color: SOFT, delay: 0.25, look: { ...LIFT, ...animate({ enter: "blur", unit: "word", order: "backward" }) } }),
					],
				}),
			},
		],
	},
	{
		id: "lower-frame",
		name: "Outlined name",
		category: "Lower thirds",
		keywords: ["name", "frame", "border", "corporate"],
		seconds: 5,
		layers: [
			{
				at: "bottom-left",
				item: column({
					gap: 2.6,
					pad: [3.2, 3.1],
					behind: [shape({ name: "Frame", shape: "rounded-rectangle", width: "fill", height: "fill", look: { fill: "rgba(8,10,15,0.55)", stroke: "#ffffff", strokeWidth: shapeUnits(0.28), strokeAlign: "inside", cornerRadius: 0, ...move({ enter: "draw-right", seconds: 0.6 }) } })],
					children: [
						text({ name: "Name", text: "Ravi Menon", size: 5, font: FONT.wide, weight: "bold", delay: 0.3, look: animate({ enter: "fade-up", unit: "word" }) }),
						text({ name: "Role", text: "Chief engineer", size: 2.8, font: FONT.wide, weight: "500", color: "#d5dbe6", delay: 0.42, look: animate({ enter: "fade-up", unit: "word" }) }),
					],
				}),
			},
		],
	},
];
