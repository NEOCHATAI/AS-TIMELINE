export type ViewerCommand =
	| "toggle"
	| "faster"
	| "pause"
	| "secondBack"
	| "secondForward"
	| "frameBack"
	| "frameForward"
	| "start"
	| "end"
	| "markIn"
	| "markOut"
	| "clearMarks"
	| "insert"
	| "overwrite"
	| "close";

/** The shortcuts of the edit, whatever keys people chose for them, do the same thing in the viewer. */
const BY_ACTION: Readonly<Record<string, ViewerCommand>> = {
	"toggle-play": "toggle",
	"shuttle-forward": "faster",
	"shuttle-stop": "pause",
	"shuttle-backward": "secondBack",
	"seek-backward": "secondBack",
	"seek-forward": "secondForward",
	"frame-step-backward": "frameBack",
	"frame-step-forward": "frameForward",
	"goto-start": "start",
	"goto-end": "end",
	"mark-in": "markIn",
	"mark-out": "markOut",
	"clear-marks": "clearMarks",
	"cancel-interaction": "close",
};

/** For keys that do nothing in the edit. */
const BY_KEY: Readonly<Record<string, ViewerCommand>> = {
	i: "markIn",
	o: "markOut",
	"alt+x": "clearMarks",
	",": "insert",
	".": "overwrite",
	escape: "close",
};

export function commandForKey({ action, key }: { action: string | undefined; key: string }): ViewerCommand | null {
	return (action === undefined ? BY_KEY[key] : BY_ACTION[action]) ?? null;
}
