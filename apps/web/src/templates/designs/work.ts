import type { Cell, Design, Shot } from "../types";
import { backdrop, cut, enter, grade, loop, nth, strips } from "./build";
import { afterTag, beforeTag, compare, feature, showName } from "./titles";

export const productPromo: Design = {
	id: "product-promo",
	name: "Product promo",
	category: "Business",
	about: "Presents a product: its name, what is good about it, and where to get it.",
	keywords: ["ad", "shop", "sale", "launch", "brand", "app", "commercial"],
	slots: 5,
	fewest: 3,
	keepsSound: false,
	look: grade("clean"),
	shots: ({ count, shape }) => {
		const card: Cell = shape === "tall" ? { x: 0.5, y: 0.34, width: 0.84, height: 0.44 } : shape === "wide" ? { x: 0.3, y: 0.5, width: 0.46, height: 0.74 } : { x: 0.28, y: 0.5, width: 0.46, height: 0.7 };
		const selling = Array.from({ length: Math.max(0, count - 2) }, (_, index): Shot => ({
			seconds: 3.2,
			transition: cut("slide-left", 0.5),
			frames: [backdrop({ clip: index + 1 }), { clip: index + 1, cell: card, look: { ...enter("rise", 0.7), ...loop("float", 35) } }],
			titles: [
				{
					title: feature,
					texts: { Number: String(index + 1).padStart(2, "0"), Feature: nth(["Made to last", "Ready in seconds", "Goes anywhere", "Loved by many"], index) },
					delay: 0.25,
				},
			],
		}));
		return [
			{ seconds: 4, frames: [{ clip: 0, look: loop("ken-burns-in", 120), effects: [{ type: "grade-basic", params: { exposure: -0.6 } }] }], titles: [{ title: "opener-gradient", texts: { Badge: "New", Title: "The name of\nyour product", Subtitle: "What it does, in a few words." }, delay: 0.2 }] },
			...selling,
			{
				seconds: 5.5,
				transition: cut("zoom-in", 0.5),
				frames: [{ clip: count - 1, look: loop("ken-burns-out", 110) }],
				titles: [
					{ title: "social-price", texts: { Small: "Only this week", Offer: "-20%" }, delay: 0.3, seconds: 2.4 },
					{ title: "end-brand", texts: { Brand: "Your brand" }, delay: 2.7 },
				],
			},
		];
	},
};

export const beforeAfter: Design = {
	id: "before-after",
	name: "Before and after",
	category: "Social",
	about: "Shows a change: first one, then the other, then both side by side.",
	keywords: ["compare", "split screen", "makeover", "renovation", "results", "progress"],
	slots: 2,
	fewest: 2,
	keepsSound: false,
	shots: ({ count, shape }) =>
		// An odd clip at the end is compared with the first one.
		Array.from({ length: Math.ceil(count / 2) }, (_, pair): Shot[] => {
			const before = pair * 2;
			const after = before + 1 < count ? before + 1 : 0;
			const [first, second] = strips({ parts: 2, shape });
			return [
				{ seconds: 2.2, ...(pair > 0 ? { transition: cut("fade", 0.5) } : {}), frames: [{ clip: before, look: loop("ken-burns-in", 60), effects: [{ type: "grade-basic", params: { saturation: 80 } }] }], titles: [{ title: beforeTag }] },
				{ seconds: 2.4, transition: cut("wipe-right", 0.9), frames: [{ clip: after, look: loop("ken-burns-in", 60) }], titles: [{ title: afterTag, delay: 0.5 }] },
				{
					seconds: 3.4,
					transition: cut("fade", 0.4),
					frames: [
						{ clip: before, cell: first },
						{ clip: after, cell: second, look: enter(shape === "tall" ? "slide-up" : "slide-left", 0.6) },
					],
					titles: [{ title: compare, delay: 0.2 }],
				},
			];
		}).flat(),
};

export const podcast: Design = {
	id: "podcast-clip",
	name: "Podcast clip",
	category: "Talk",
	about: "Someone talking in a frame, with the topic on top and room for captions below.",
	keywords: ["interview", "speech", "talking", "captions", "subtitles", "show"],
	slots: 1,
	fewest: 1,
	keepsSound: true,
	look: grade("clean"),
	shots: ({ count, shape }) => {
		// The lowest quarter stays empty: that is where captions go.
		const picture: Cell = shape === "tall" ? { x: 0.5, y: 0.43, width: 0.9, height: 0.42 } : shape === "wide" ? { x: 0.5, y: 0.47, width: 0.56, height: 0.52 } : { x: 0.5, y: 0.47, width: 0.8, height: 0.48 };
		const seconds = count === 1 ? 30 : 15;
		return Array.from({ length: count }, (_, clip): Shot => ({
			seconds,
			...(clip > 0 ? { transition: cut("fade", 0.4) } : {}),
			frames: [backdrop({ clip }), { clip, cell: picture, border: { size: 0.35, color: "#ff9d5c" }, look: clip === 0 ? enter("rise", 0.7) : {} }],
			// The line at the bottom has to fill once over the whole edit.
			titles: clip === 0 ? [{ title: showName, seconds: seconds * count }] : [],
		}));
	},
};
