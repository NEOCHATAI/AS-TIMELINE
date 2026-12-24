import { useEffect } from "react";
import { shuttleKeys } from "./shuttle-keys";

/** Lets J, K and L know which keys are held down. Used once, where playback is on screen. */
export function useShuttleKeys(): void {
	useEffect(() => shuttleKeys.attach(window), []);
}
