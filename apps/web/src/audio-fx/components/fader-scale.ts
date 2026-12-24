import { TRACK_VOLUME_MAX, TRACK_VOLUME_MIN } from "../track-audio";

const TAPER = 1.6;
const SPAN = TRACK_VOLUME_MAX - TRACK_VOLUME_MIN;

/** Height on a fader or meter from 0 to 1. The useful range near 0 dB gets most of the room. */
export function dbToPosition(db: number): number {
	const share = Math.min(1, Math.max(0, (db - TRACK_VOLUME_MIN) / SPAN));
	return share ** TAPER;
}

export function positionToDb(position: number): number {
	const share = Math.min(1, Math.max(0, position)) ** (1 / TAPER);
	return TRACK_VOLUME_MIN + share * SPAN;
}

export function formatDb(db: number): string {
	if (db <= TRACK_VOLUME_MIN) return "Off";
	const rounded = Math.round(db * 10) / 10;
	return rounded > 0 ? `+${rounded.toFixed(1)}` : rounded.toFixed(1);
}

export function formatPan(pan: number): string {
	const amount = Math.round(Math.abs(pan));
	if (amount === 0) return "C";
	return `${pan < 0 ? "L" : "R"}${amount}`;
}
