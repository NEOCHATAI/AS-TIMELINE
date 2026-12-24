// What the page may ask the system for. Everything is refused except a few
// harmless things and the microphone, which only voice recording uses. The
// camera and the screen are never allowed.

import { APP_ORIGIN } from "./web-protocol.mjs";

const HARMLESS = new Set(["clipboard-sanitized-write", "persistent-storage", "fullscreen"]);

/** Origins come with and without a slash at the end, depending on who asks. */
const isAppPage = (url) => typeof url === "string" && (url === APP_ORIGIN || url.startsWith(`${APP_ORIGIN}/`));

/** The page wants to open the microphone: sound alone, and from the window itself. */
export function isMicrophoneRequest(permission, details) {
	const types = details?.mediaTypes;
	return (
		permission === "media" &&
		Array.isArray(types) &&
		types.length === 1 &&
		types[0] === "audio" &&
		details.isMainFrame === true &&
		isAppPage(details.requestingUrl)
	);
}

export function mayRequest(permission, details) {
	return HARMLESS.has(permission) || isMicrophoneRequest(permission, details);
}

/** Asked without opening anything, for example to show the names of the microphones. */
export function mayUse(permission, origin, details) {
	return HARMLESS.has(permission) || (permission === "media" && details?.mediaType === "audio" && isAppPage(origin));
}

/** The page of the system's settings that turns the microphone on for apps. */
export const MICROPHONE_SETTINGS = {
	win32: "ms-settings:privacy-microphone",
	darwin: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
};
