// Lowers music under speech as ordinary volume keyframes. Works on plain
// numbers so it can be tested on its own; times are in the caller's unit.

export interface VolumeKey {
	id: string;
	time: number;
	/** dB. */
	value: number;
}

export interface DuckRange {
	start: number;
	end: number;
}

export interface DuckShape {
	/** How much quieter the music gets, in dB (positive). */
	amountDb: number;
	/** Time to fade down before speech starts. */
	attack: number;
	/** Time to come back up after it ends. */
	release: number;
	/** Pauses shorter than this stay ducked. */
	hold: number;
}

const DUCK_ID = "duck@";

export const isDuckKey = ({ id }: Pick<VolumeKey, "id">) => id.startsWith(DUCK_ID);

/** Keyframes that ducking added are dropped, and the user's own get their level back. */
export function removeDucking<TKey extends VolumeKey>(keys: readonly TKey[]): TKey[] {
	return keys.flatMap((key) => {
		if (!isDuckKey(key)) return [key];
		const [value, id] = key.id.slice(DUCK_ID.length).split("|");
		return id ? [{ ...key, id, value: Number(value) }] : [];
	});
}

/** Joins speech with short pauses in between, keeping what overlaps the clip. */
export function mergeForDucking({
	speech,
	clip,
	shape,
}: {
	speech: readonly DuckRange[];
	clip: DuckRange;
	shape: DuckShape;
}): DuckRange[] {
	const merged: DuckRange[] = [];
	for (const range of [...speech].sort((a, b) => a.start - b.start)) {
		if (range.end <= clip.start || range.start >= clip.end) continue;
		const last = merged.at(-1);
		if (last && range.start - last.end < shape.hold + shape.attack + shape.release) {
			last.end = Math.max(last.end, range.end);
		} else merged.push({ ...range });
	}
	return merged;
}

/**
 * Volume keyframes for one clip, at times counted from its start. `levelAt`
 * is the clip's own volume, which ducking is added on top of.
 */
export function planDucking({
	speech,
	clip,
	shape,
	keys,
	levelAt,
	minDb,
}: {
	speech: readonly DuckRange[];
	clip: DuckRange;
	shape: DuckShape;
	/** The user's own keyframes, without earlier ducking. */
	keys: readonly VolumeKey[];
	levelAt: (time: number) => number;
	minDb: number;
}): VolumeKey[] {
	const ducks = mergeForDucking({ speech, clip, shape }).map(({ start, end }) => ({
		start: start - clip.start,
		end: end - clip.start,
	}));
	if (ducks.length === 0) return [...keys];
	const duration = clip.end - clip.start;
	const depthAt = (time: number) =>
		ducks.reduce((deepest, { start, end }) => {
			if (time >= start && time <= end) return shape.amountDb;
			const share =
				time < start ? 1 - (start - time) / shape.attack : 1 - (time - end) / shape.release;
			return Math.max(deepest, shape.amountDb * Math.max(0, share));
		}, 0);
	const lowered = (time: number, level: number) => Math.max(minDb, level - depthAt(time));

	const own = keys.map((key) => {
		const value = lowered(key.time, key.value);
		return value === key.value ? key : { ...key, id: `${DUCK_ID}${key.value}|${key.id}`, value };
	});
	const taken = new Set(own.map((key) => Math.round(key.time)));
	const corners = ducks.flatMap(({ start, end }) => [
		start - shape.attack,
		start,
		end,
		end + shape.release,
	]);
	const added = [...new Set(corners.map((time) => Math.round(Math.min(duration, Math.max(0, time)))))]
		.filter((time) => !taken.has(time))
		.map((time) => ({ id: `${DUCK_ID}${time}`, time, value: lowered(time, levelAt(time)) }));
	return [...own, ...added].sort((a, b) => a.time - b.time);
}
