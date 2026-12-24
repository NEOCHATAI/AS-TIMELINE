import { ExchangeError, TICKS_PER_SECOND, type ExchangeRate } from "./types";

const NTSC_BASES = [24, 30, 48, 60, 120];

export const rateToFloat = ({ numerator, denominator }: ExchangeRate) =>
	numerator / denominator;

export const ratesEqual = (a: ExchangeRate, b: ExchangeRate) =>
	a.numerator * b.denominator === b.numerator * a.denominator;

/** The whole number of frames a timecode counts per second (30 for 29.97). */
export const timebaseOf = (rate: ExchangeRate) => Math.round(rateToFloat(rate));

export const isNtsc = (rate: ExchangeRate) =>
	Math.abs(rateToFloat(rate) - (timebaseOf(rate) * 1000) / 1001) < 1e-6;

export const isDropFrameRate = (rate: ExchangeRate) =>
	isNtsc(rate) && timebaseOf(rate) % 30 === 0;

export const ntscRate = (timebase: number): ExchangeRate => ({
	numerator: timebase * 1000,
	denominator: 1001,
});

export const wholeRate = (timebase: number): ExchangeRate => ({
	numerator: timebase,
	denominator: 1,
});

/** Names the exact rate behind a rounded one: 23.98 is 24000/1001. */
export function rateFromFloat(fps: number): ExchangeRate | null {
	if (!Number.isFinite(fps) || fps < 1 || fps > 1000) return null;
	const whole = Math.round(fps);
	if (Math.abs(fps - whole) < 0.004) return wholeRate(whole);
	const ntsc = NTSC_BASES.find(
		(base) => Math.abs(fps - (base * 1000) / 1001) < 0.012,
	);
	if (ntsc) return ntscRate(ntsc);
	return { numerator: Math.round(fps * 1000), denominator: 1000 };
}

export const ticksPerFrame = (rate: ExchangeRate) =>
	(TICKS_PER_SECOND * rate.denominator) / rate.numerator;

export const framesToTicks = (frames: number, rate: ExchangeRate) =>
	Math.round(
		(frames * TICKS_PER_SECOND * rate.denominator) / rate.numerator,
	);

export const ticksToFrames = (ticks: number, rate: ExchangeRate) =>
	Math.round((ticks * rate.numerator) / (TICKS_PER_SECOND * rate.denominator));

export const secondsToTicks = (seconds: number) =>
	Math.round(seconds * TICKS_PER_SECOND);

export const ticksToSeconds = (ticks: number) => ticks / TICKS_PER_SECOND;

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** Drop frame skips the first 2 (or 4) numbers of every minute but each tenth. */
const droppedPerMinute = (timebase: number) => Math.round(timebase / 15);

export function formatTimecode({
	frames,
	rate,
	dropFrame = false,
}: {
	frames: number;
	rate: ExchangeRate;
	dropFrame?: boolean;
}): string {
	const base = timebaseOf(rate);
	let count = Math.max(0, Math.round(frames));
	const drop = dropFrame && isDropFrameRate(rate);
	if (drop) {
		const dropped = droppedPerMinute(base);
		const perTenMinutes = base * 600 - dropped * 9;
		const perMinute = base * 60 - dropped;
		const tens = Math.floor(count / perTenMinutes);
		const rest = count % perTenMinutes;
		const minutes =
			rest < base * 60 ? 0 : 1 + Math.floor((rest - base * 60) / perMinute);
		count += dropped * (tens * 9 + minutes);
	}
	const seconds = Math.floor(count / base);
	return [
		pad(Math.floor(seconds / 3600)),
		pad(Math.floor(seconds / 60) % 60),
		pad(seconds % 60),
	]
		.join(":")
		.concat(drop ? ";" : ":", pad(count % base));
}

const TIMECODE = /^(\d{1,3})[:;.](\d{1,2})[:;.](\d{1,2})[:;.,](\d{1,3})$/;

export function isTimecode(text: string): boolean {
	return TIMECODE.test(text.trim());
}

/** Frame count of a timecode, or null if it isn't one. A `;` means drop frame. */
export function parseTimecode({
	text,
	rate,
	dropFrame = false,
}: {
	text: string;
	rate: ExchangeRate;
	dropFrame?: boolean;
}): number | null {
	const match = TIMECODE.exec(text.trim());
	if (!match) return null;
	const [hours, minutes, seconds, frames] = match.slice(1).map(Number);
	const base = timebaseOf(rate);
	const total = (hours * 3600 + minutes * 60 + seconds) * base + frames;
	if (!(dropFrame || text.includes(";")) || !isDropFrameRate(rate)) return total;
	const totalMinutes = hours * 60 + minutes;
	return (
		total -
		droppedPerMinute(base) * (totalMinutes - Math.floor(totalMinutes / 10))
	);
}

/** Final Cut's time format: whole seconds, or an exact fraction of one. */
export function formatRational(frames: number, rate: ExchangeRate): string {
	const numerator = frames * rate.denominator;
	return numerator % rate.numerator === 0
		? `${numerator / rate.numerator}s`
		: `${numerator}/${rate.numerator}s`;
}

function greatestDivisor(a: number, b: number): number {
	return b === 0 ? a : greatestDivisor(b, a % b);
}

/** The same format for a time that needn't sit on a frame. */
export function formatExact(ticks: number): string {
	const whole = Math.round(ticks);
	const divisor = greatestDivisor(Math.abs(whole), TICKS_PER_SECOND) || 1;
	const denominator = TICKS_PER_SECOND / divisor;
	return denominator === 1
		? `${whole / divisor}s`
		: `${whole / divisor}/${denominator}s`;
}

const RATIONAL = /^(-?\d+(?:\.\d+)?)(?:\/(\d+))?s?$/;

export function parseRational(text: string | undefined): number | null {
	const match = RATIONAL.exec(text?.trim() ?? "");
	if (!match) return null;
	const denominator = match[2] ? Number(match[2]) : 1;
	if (denominator === 0) return null;
	const ticks = (Number(match[1]) * TICKS_PER_SECOND) / denominator;
	return Number.isFinite(ticks) ? Math.round(ticks) : null;
}

export function requireRate(rate: ExchangeRate): ExchangeRate {
	const fps = rateToFloat(rate);
	if (!Number.isFinite(fps) || fps < 1 || fps > 1000) {
		throw new ExchangeError("This timeline has no usable frame rate.");
	}
	return rate;
}
