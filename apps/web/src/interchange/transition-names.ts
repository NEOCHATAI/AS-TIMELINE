// The app's transitions, and what the closest one is called elsewhere.

export interface TransitionNames {
	/** The app's own type. */
	type: string;
	name: string;
	/** True when other editors have the same thing under this name. */
	standard: boolean;
	/** SMPTE wipe number for EDLs and Final Cut 7. */
	wipe?: number;
}

const DISSOLVE: TransitionNames = {
	type: "fade",
	name: "Cross Dissolve",
	standard: true,
};

const KNOWN: TransitionNames[] = [
	DISSOLVE,
	{ type: "dip-black", name: "Dip to Black", standard: true },
	{ type: "dip-white", name: "Dip to White", standard: true },
	{ type: "wipe-left", name: "Wipe Left", standard: true, wipe: 1 },
	{ type: "wipe-right", name: "Wipe Right", standard: true, wipe: 1 },
	{ type: "wipe-up", name: "Wipe Up", standard: true, wipe: 2 },
	{ type: "wipe-down", name: "Wipe Down", standard: true, wipe: 2 },
];

export function describeTransitionType(type: string): TransitionNames {
	return KNOWN.find((entry) => entry.type === type) ?? { ...DISSOLVE, type, standard: false };
}

const PATTERNS: Array<[RegExp, string]> = [
	[/(dip|fade|dissolve).*white|flash/, "dip-white"],
	[/(dip|fade|dissolve).*(black|colou?r)/, "dip-black"],
	[/(push|slide|slip).*right/, "slide-right"],
	[/(push|slide|slip).*(up|top)/, "slide-up"],
	[/(push|slide|slip).*(down|bottom)/, "slide-down"],
	[/push|slide|slip/, "slide-left"],
	[/clock|radial/, "clock"],
	[/blind|band/, "blinds"],
	[/iris|circle/, "circle-open"],
	[/wipe.*right/, "wipe-right"],
	[/wipe.*(up|top)/, "wipe-up"],
	[/wipe.*(down|bottom)/, "wipe-down"],
	[/wipe/, "wipe-left"],
	[/spin/, "spin"],
	[/zoom.*out/, "zoom-out"],
	[/zoom/, "zoom-in"],
	[/blur/, "blur"],
	[/glitch/, "glitch"],
	[/pixel|mosaic/, "pixelate"],
];

/** The app's transition for another editor's name; `exact` if it is the same. */
export function transitionFromName(name: string | undefined): {
	type: string;
	exact: boolean;
} {
	const text = (name ?? "").toLowerCase();
	const match = PATTERNS.find(([pattern]) => pattern.test(text));
	if (match) return { type: match[1], exact: true };
	return { type: "fade", exact: !text || /dissolve|fade|smpte/.test(text) };
}
