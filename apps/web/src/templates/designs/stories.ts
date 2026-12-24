import type { Design, Frame, Shot } from "../types";
import { backdrop, cut, enter, grade, loop, nth, pattern } from "./build";
import { wall } from "./fast";
import { birthday, day, place, verse, withLove } from "./titles";

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const DRIFTS = ["ken-burns-in", "ken-burns-pan", "ken-burns-out", "handheld"] as const;

/** A whole photo with a white edge on its own blurred picture. */
const print = ({ clip, rotate, seconds, width = 0.72 }: { clip: number; rotate: number; seconds: number; width?: number }): Shot => ({
	seconds,
	transition: cut("fade", 0.6),
	frames: [
		backdrop({ clip, look: loop("ken-burns-in") }),
		{ clip, cell: { x: 0.5, y: 0.5, width, height: width }, fit: "inside", rotate, border: { size: 1.4, color: "#fbf8f1" }, look: { ...enter("rise", 0.7), ...loop("float", 40) } },
	],
});

export const travelDiary: Design = {
	id: "travel-diary",
	name: "Travel diary",
	category: "Stories",
	about: "Calm, warm pictures of a trip, with the place and the day.",
	keywords: ["holiday", "vacation", "trip", "vlog", "journey", "summer"],
	slots: 9,
	fewest: 3,
	keepsSound: true,
	look: grade("golden-hour"),
	over: [{ type: "film-grain", params: { intensity: 18 } }],
	shots: ({ count }) => {
		const scene = (clip: number, seconds: number): Shot => ({
			seconds,
			transition: cut(nth(["fade", "slide-left", "fade", "blur"], clip), 0.7),
			frames: [{ clip, look: loop(nth(DRIFTS, clip), 90) }],
		});
		let days = 0;
		const middle = pattern({
			count: count - 1,
			first: 1,
			rounds: [
				{
					takes: 1,
					make: ({ first }) => {
						days += 1;
						return { ...scene(first, 3.4), titles: [{ title: day, texts: { Day: `Day ${nth(NUMBERS, days - 1)}` }, delay: 0.4, seconds: 2.8 }] };
					},
				},
				{ takes: 1, make: ({ first }) => scene(first, 2.4) },
				{ takes: 1, make: ({ first }) => print({ clip: first, rotate: nth([-3, 3], first), seconds: 3 }) },
				{ takes: 1, make: ({ first }) => scene(first, 2.8) },
			],
		});
		return [
			{ seconds: 4.5, frames: [{ clip: 0, look: loop("ken-burns-in", 80) }], titles: [{ title: "opener-place", texts: { Date: "Our trip", Place: "Somewhere new", Coordinates: "A travel diary" }, delay: 0.3 }] },
			...middle,
			{ ...scene(count - 1, 4), transition: cut("fade", 1), titles: [{ title: "minimal-underline", texts: { Title: "Until next time" }, delay: 0.6 }] },
		];
	},
};

export const quote: Design = {
	id: "quote-lyric",
	name: "Quote or lyric",
	category: "Stories",
	about: "One line of words at a time over slow, soft pictures.",
	keywords: ["lyrics", "poem", "words", "text", "calm", "motivation"],
	slots: 4,
	fewest: 1,
	keepsSound: false,
	look: grade("overcast"),
	over: [{ type: "film-grain", params: { intensity: 28 } }],
	shots: ({ count }) =>
		Array.from({ length: count }, (_, clip): Shot => {
			const isLast = clip === count - 1 && count > 1;
			return {
				seconds: isLast ? 5 : 4.2,
				transition: cut("blur", 1),
				frames: [{ clip, look: loop(nth(DRIFTS, clip), 70), effects: [{ type: "blur", params: { intensity: 12 } }] }],
				titles: [
					isLast
						? { title: "quote-centered", texts: { Quote: "And the last line,\nthe one that stays." }, delay: 0.4 }
						: { title: verse, texts: { Line: nth(["Write the first line here", "then the next one", "and let it breathe"], clip) }, delay: 0.3 },
				],
			};
		}),
};

export const topList: Design = {
	id: "top-five",
	name: "Top five",
	category: "Social",
	about: "Counts down to number one, however many clips you pick.",
	keywords: ["countdown", "list", "ranking", "best", "top 5", "top 10"],
	slots: 5,
	fewest: 3,
	keepsSound: true,
	look: grade("outdoor-pop"),
	shots: ({ count }) =>
		Array.from({ length: count }, (_, clip): Shot => {
			const number = count - clip;
			const isWinner = number === 1;
			return {
				seconds: isWinner ? 5 : 3.6,
				transition: isWinner ? cut("dip-white", 0.5) : cut("slide-up", 0.35),
				frames: [{ clip, look: { ...loop(isWinner ? "ken-burns-in" : nth(DRIFTS, clip), isWinner ? 160 : 90) } }],
				titles: [
					...(clip === 0 ? [{ title: "chapter-progress", texts: { Count: `Top ${count}`, Title: "What this list is about" }, seconds: 3.2 }] : []),
					{ title: place, texts: { Number: String(number), ...(isWinner ? { Name: "The winner", Why: "Nothing else comes close" } : {}) }, delay: clip === 0 ? 0.4 : 0.2 },
				],
			};
		}),
};

export const birthdayVideo: Design = {
	id: "birthday",
	name: "Birthday",
	category: "Celebrate",
	about: "Balloons, printed photos and a wish to end with.",
	keywords: ["party", "anniversary", "wish", "family", "friends", "love"],
	slots: 10,
	fewest: 3,
	keepsSound: false,
	look: grade("skin-glow"),
	shots: ({ count, shape }) => {
		const pair = (first: number): Shot => ({
			seconds: 3,
			transition: cut("circle-open", 0.7),
			frames: [
				backdrop({ clip: first }),
				...[0, 1].map((index): Frame => ({
					clip: first + index,
					cell: shape === "tall" ? { x: 0.5, y: 0.28 + index * 0.44, width: 0.8, height: 0.38 } : { x: 0.27 + index * 0.46, y: 0.5, width: 0.4, height: shape === "wide" ? 0.72 : 0.6 },
					rotate: index === 0 ? -4 : 4,
					border: { size: 1.8, color: "#ffffff" },
					delay: index * 0.4,
					look: { ...enter("spring", 0.8), ...loop("sway", 30) },
				})),
			],
		});
		const middle = pattern({
			count: count - 1,
			first: 1,
			rounds: [
				{ takes: 1, make: ({ first }) => ({ seconds: 2.6, transition: cut("circle-open", 0.7), frames: [{ clip: first, look: loop("ken-burns-in", 110) }] }) },
				{ takes: 2, make: ({ first }) => pair(first) },
				{ takes: 1, make: ({ first }) => print({ clip: first, rotate: 3, seconds: 2.8 }) },
				{ takes: 4, make: ({ first }) => wall({ first }) },
			],
		});
		return [
			{ seconds: 4, frames: [{ clip: 0, look: loop("ken-burns-out", 90) }], titles: [{ title: birthday, delay: 0.2 }] },
			...middle,
			{ seconds: 4, transition: cut("fade", 0.8), frames: [{ clip: count - 1, look: loop("ken-burns-in", 70) }], titles: [{ title: withLove, delay: 0.5 }] },
		];
	},
};
