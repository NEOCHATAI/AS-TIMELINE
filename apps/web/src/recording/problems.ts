// Plain words for everything that can keep a microphone from opening.

/** What the system says about the microphone, from the desktop shell. */
export type MicrophoneAccess = "granted" | "denied" | "restricted" | "not-determined" | "unknown";

export interface MicrophoneProblem {
	title: string;
	help: string;
	/** The system's own switch is off, so a button to its settings helps. */
	isBlockedBySystem: boolean;
}

export function explainMicrophoneError({
	errorName,
	access,
	isMac,
}: {
	/** `name` of the error the browser gave. */
	errorName: string;
	access: MicrophoneAccess;
	isMac: boolean;
}): MicrophoneProblem {
	// Asked first: with the switch off, the browser's own error can be anything.
	if (access === "denied" || access === "restricted") {
		return isMac
			? {
					title: "macOS is blocking the microphone",
					help: "Turn this app on under Privacy & Security, Microphone. Then start the app again.",
					isBlockedBySystem: true,
				}
			: {
					title: "Windows is blocking the microphone",
					help: "In the privacy settings, turn on microphone access, also for desktop apps. Then try again.",
					isBlockedBySystem: true,
				};
	}
	switch (errorName) {
		case "NotFoundError":
		case "OverconstrainedError":
			return { title: "No microphone found", help: "Plug one in, then try again.", isBlockedBySystem: false };
		case "NotAllowedError":
		case "SecurityError":
			return { title: "The microphone isn't allowed", help: "Allow it for this app, then try again.", isBlockedBySystem: false };
		case "NotReadableError":
		case "AbortError":
			return { title: "The microphone didn't open", help: "Another app may be using it. Close that app, then try again.", isBlockedBySystem: false };
		default:
			return { title: "The microphone didn't open", help: "Try another microphone, or unplug it and plug it in again.", isBlockedBySystem: false };
	}
}
