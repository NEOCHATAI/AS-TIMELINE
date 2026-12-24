// Decides where the narrower picture stands at each moment. It holds still for
// as long as that is good enough, and otherwise moves once, slowly, the way a
// person at the camera would. With somebody who walks on and on it goes along in
// one long move. Which moments to move at is found over the whole shot at once
// (dynamic programming), so it neither chases nor comes too late.

/** 0 (left or top) to 1: where the window stands in the room it has. */
export interface Look {
	/** Seconds on the timeline. */
	time: number;
	/** Seconds this look stands for. */
	length: number;
	/** How good each of PLACES positions is, 0..1. */
	scores: Float32Array;
	/** What lies between this look and the one before it. */
	after: Boundary;
}

/** "same": the shot goes on. "jump": a cut within one take. "new": another shot. */
export type Boundary = "same" | "jump" | "new";

export interface Hold {
	from: number;
	to: number;
	place: number;
	/** How it starts. */
	after: Boundary;
}

/** A point of the finished path. In between, a smooth curve with these slopes. */
export interface PathPoint {
	time: number;
	value: number;
	/** Per second. */
	slope: number;
}

export const PLACES = 65;

/** What a move costs, in seconds of a picture that shows none of the subject. */
const MOVE = 0.5;
/** The same for going on in the direction of a move that has only just been made. */
const GO_ON = 0.02;
/** Extra for a move from one end to the other. */
const DISTANCE = 0.4;
/** Another place after a cut within one take: allowed, but it should be worth it. */
const JUMP = 0.3;

/** Shorter stays at the start or end of a shot aren't worth a move. */
const SHORTEST_STAY = 0.8;
/** Moves in one direction with less than this between them become one long one. */
const PAUSE = 1.5;
/** A long move that has a shorter stay than this at an end of the shot was under way there already. */
const UNDER_WAY = 1.05;
/** Moves smaller than this can't be seen as anything but a twitch. */
const SMALLEST_MOVE = 0.06;

/** The best place for every stretch of time. */
export function findHolds(looks: readonly Look[]): Hold[] {
	if (looks.length === 0) return [];
	// A state is a place and how it was reached: at rest, or by a move to the right or the left so many looks ago.
	const longest = Math.max(...looks.map(({ length }) => length), 0.01);
	const recent = Math.max(1, Math.min(12, Math.floor((PAUSE - 0.05) / longest)));
	const lanes = 1 + 2 * recent;
	const laneOf = (direction: number, looksAgo: number) => (looksAgo >= recent ? 0 : 1 + (direction > 0 ? 0 : recent) + looksAgo);
	const states = lanes * PLACES;
	const cameFrom = looks.map(() => new Int16Array(states));
	let cost = new Float64Array(states).fill(Infinity).fill(0, 0, PLACES);

	for (const [index, { scores, length, after }] of looks.entries()) {
		const next = new Float64Array(states).fill(Infinity);
		const from = cameFrom[index];
		const reach = (state: number, value: number, origin: number) => {
			if (value >= next[state]) return;
			next[state] = value;
			from[state] = origin;
		};
		const anywhere = cheapestLane({ cost, lanes: Array.from({ length: lanes }, (_, lane) => lane) });
		if (index > 0 && after !== "same") {
			// After a cut it starts at rest.
			const { best, origin } = cheapestMove({ from: anywhere, change: after === "new" ? 0 : JUMP, distance: 0, direction: 0 });
			for (let place = 0; place < PLACES; place++) {
				reach(place, best[place], origin[place]);
				if (after === "jump") reach(place, anywhere.cost[place], anywhere.state[place]);
			}
		} else {
			for (let place = 0; place < PLACES; place++) {
				reach(place, cost[place], place);
				for (const direction of [1, -1]) {
					for (let ago = 0; ago < recent; ago++) {
						const state = laneOf(direction, ago) * PLACES + place;
						reach(laneOf(direction, ago + 1) * PLACES + place, cost[state], state);
					}
				}
			}
			for (const direction of index > 0 ? [1, -1] : []) {
				const going = cheapestLane({ cost, lanes: Array.from({ length: recent }, (_, ago) => laneOf(direction, ago)) });
				for (const move of [
					cheapestMove({ from: anywhere, change: MOVE, distance: DISTANCE, direction }),
					cheapestMove({ from: going, change: GO_ON, distance: DISTANCE, direction }),
				]) {
					for (let place = 0; place < PLACES; place++) reach(laneOf(direction, 0) * PLACES + place, move.best[place], move.origin[place]);
				}
			}
		}
		for (let state = 0; state < states; state++) {
			const place = state % PLACES;
			// The last bit keeps the window in the middle when it makes no difference.
			next[state] += length * (1 - scores[place] + 0.05 * Math.abs(place / (PLACES - 1) - 0.5));
		}
		cost = next;
	}

	const places = new Array<number>(looks.length);
	let state = cost.indexOf(Math.min(...cost));
	for (let index = looks.length - 1; index >= 0; index--) {
		places[index] = state % PLACES;
		state = cameFrom[index][state];
	}
	const holds: Hold[] = [];
	for (const [index, { time, length, after }] of looks.entries()) {
		const last = holds.at(-1);
		const place = places[index] / (PLACES - 1);
		const isSame = last !== undefined && last.place === place && after === "same";
		if (isSame) last.to = time + length;
		else holds.push({ from: time, to: time + length, place, after: index === 0 ? "new" : after });
	}
	return holds;
}

interface Cheapest {
	cost: Float64Array;
	state: Int16Array;
}

/** For each place, the cheapest of these ways to be there. */
function cheapestLane({ cost, lanes }: { cost: Float64Array; lanes: readonly number[] }): Cheapest {
	const least = new Float64Array(PLACES).fill(Infinity);
	const state = new Int16Array(PLACES);
	for (const lane of lanes) {
		for (let place = 0; place < PLACES; place++) {
			const value = cost[lane * PLACES + place];
			if (value >= least[place]) continue;
			least[place] = value;
			state[place] = lane * PLACES + place;
		}
	}
	return { cost: least, state };
}

/** For each place, the least it costs to come from somewhere to the left (direction 1), to the right (-1) or from anywhere (0). */
function cheapestMove({ from, change, distance, direction }: { from: Cheapest; change: number; distance: number; direction: number }): { best: Float64Array; origin: Int16Array } {
	const step = distance / (PLACES - 1);
	const best = new Float64Array(PLACES).fill(Infinity);
	const origin = new Int16Array(PLACES);
	const sweep = (start: number, by: 1 | -1) => {
		let [least, at] = [Infinity, 0];
		for (let place = start; place >= 0 && place < PLACES; place += by) {
			if (least + step + change < best[place]) {
				best[place] = least + step + change;
				origin[place] = at;
			}
			least += step;
			if (from.cost[place] < least) [least, at] = [from.cost[place], from.state[place]];
		}
	};
	if (direction >= 0) sweep(0, 1);
	if (direction <= 0) sweep(PLACES - 1, -1);
	if (direction === 0) {
		for (let place = 0; place < PLACES; place++) {
			if (from.cost[place] + change >= best[place]) continue;
			best[place] = from.cost[place] + change;
			origin[place] = from.state[place];
		}
	}
	return { best, origin };
}

/** The holds of each shot, without stays and moves too small to bother with. */
export function shotsOf(holds: readonly Hold[]): Hold[][] {
	const shots: Hold[][] = [];
	for (const hold of holds) {
		if (hold.after === "same" && shots.length > 0) shots.at(-1)?.push({ ...hold });
		else shots.push([{ ...hold }]);
	}
	return shots.map(calmed);
}

function calmed(shot: Hold[]): Hold[] {
	const holds = [...shot];
	const [start, end] = [shot[0].from, shot[shot.length - 1].to];
	const lengthOf = ({ from, to }: Hold) => to - from;
	// In a longer move the first and last places belong to the way.
	const isOneWay = (a: Hold, b: Hold, c: Hold | undefined) => c !== undefined && lengthOf(b) < PAUSE && Math.sign(b.place - a.place) === Math.sign(c.place - b.place);
	while (holds.length > 1 && lengthOf(holds[0]) < SHORTEST_STAY && !isOneWay(holds[0], holds[1], holds[2])) holds.shift();
	while (holds.length > 1 && lengthOf(holds[holds.length - 1]) < SHORTEST_STAY && !isOneWay(holds[holds.length - 1], holds[holds.length - 2], holds.at(-3))) holds.pop();
	for (let index = 1; index < holds.length; ) {
		const [before, here] = [holds[index - 1], holds[index]];
		if (Math.abs(here.place - before.place) >= SMALLEST_MOVE) {
			index++;
			continue;
		}
		const place = lengthOf(before) >= lengthOf(here) ? before.place : here.place;
		holds.splice(index - 1, 2, { ...before, to: here.to, place });
	}
	holds[0] = { ...holds[0], from: start, after: shot[0].after };
	holds[holds.length - 1] = { ...holds[holds.length - 1], to: end };
	return holds;
}

/**
 * `room` is how far the window can go, in widths of the window. Points for one shot: still, eased moves, still.
 * With somebody who walks in or out of the shot it moves from the first frame, or to the last.
 */
export function pathOf({ shot, room }: { shot: readonly Hold[]; room: number }): PathPoint[] {
	const points: PathPoint[] = [{ time: shot[0].from, value: shot[0].place, slope: 0 }];
	const directionAt = (index: number) => Math.sign(shot[index].place - shot[index - 1].place);
	let isOut = false;
	for (let index = 1; index < shot.length; ) {
		let last = index;
		while (last + 1 < shot.length && shot[last].to - shot[last].from < PAUSE && directionAt(last + 1) === directionAt(index)) last++;
		const timeFor = (at: number) => Math.min(1.8, Math.max(0.7, 0.6 + 0.9 * room * Math.abs(shot[at].place - shot[at - 1].place)));
		// Never before the last move ended, and never past the middle of the stays around it.
		const middle = ({ from, to }: Hold) => (from + to) / 2;
		const isUnderWay = (hold: Hold) => last > index && hold.to - hold.from < UNDER_WAY;
		const comesIn = index === 1 && isUnderWay(shot[0]);
		const goesOut = last === shot.length - 1 && isUnderWay(shot[last]);
		/** Where the move is at a moment before or after these two places, at the same speed. */
		const onward = (a: Hold, b: Hold, time: number) => Math.min(1, Math.max(0, b.place + ((b.place - a.place) / (middle(b) - middle(a))) * (time - middle(b))));
		const begin = Math.max(shot[index].from - timeFor(index) / 2, index === 1 ? shot[0].from : middle(shot[index - 1]));
		const end = Math.min(shot[last].from + timeFor(last) / 2, last === shot.length - 1 ? shot[last].to : middle(shot[last]));
		const group = [
			...(comesIn
				? [{ time: shot[0].from, value: onward(shot[1], shot[0], shot[0].from) }, { time: middle(shot[0]), value: shot[0].place }]
				: [{ time: begin, value: shot[index - 1].place }]),
			...shot.slice(index, last).map((hold) => ({ time: middle(hold), value: hold.place })),
			...(goesOut
				? [{ time: middle(shot[last]), value: shot[last].place }, { time: shot[last].to, value: onward(shot[last - 1], shot[last], shot[last].to) }]
				: [{ time: end, value: shot[last].place }]),
		];
		const speeds = group.slice(1).map(({ time, value }, at) => (value - group[at].value) / Math.max(1e-6, time - group[at].time));
		if (comesIn) points.length = 0;
		isOut = goesOut;
		points.push(
			...group.map(({ time, value }, at) => {
				const [before, after] = [speeds[at - 1], speeds[at]];
				if (at === 0 && comesIn) return { time, value, slope: after };
				if (at === group.length - 1 && goesOut) return { time, value, slope: before };
				if (before * after <= 0) return { time, value, slope: 0 };
				// The harmonic mean never overshoots (Fritsch and Butland, 1984).
				return { time, value, slope: at === 0 || at === group.length - 1 ? 0 : (2 * before * after) / (before + after) };
			}),
		);
		index = last + 1;
	}
	if (!isOut) points.push({ time: shot[shot.length - 1].to, value: shot[shot.length - 1].place, slope: 0 });
	return points.filter(({ time }, index) => index === 0 || time > points[index - 1].time + 1e-6);
}

/** Where the path is at a moment, and how fast it goes. Still before the first point and after the last. */
export function pathAt({ path, time }: { path: readonly PathPoint[]; time: number }): PathPoint {
	const next = path.findIndex((point) => point.time > time);
	if (next === 0) return { ...path[0], time, slope: 0 };
	if (next < 0) return { ...path[path.length - 1], time, slope: 0 };
	const [a, b] = [path[next - 1], path[next]];
	const span = b.time - a.time;
	const t = (time - a.time) / span;
	const [p0, p1, p2, p3] = [a.value, a.value + (a.slope * span) / 3, b.value - (b.slope * span) / 3, b.value];
	const u = 1 - t;
	return {
		time,
		value: u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3,
		slope: (3 * (u * u * (p1 - p0) + 2 * u * t * (p2 - p1) + t * t * (p3 - p2))) / span,
	};
}

/** The part of a path between two moments. A move cut in two goes on exactly as it was. */
export function cutPath({ path, from, to }: { path: readonly PathPoint[]; from: number; to: number }): PathPoint[] {
	const inside = path.filter(({ time }) => time > from + 1e-6 && time < to - 1e-6);
	const points = [pathAt({ path, time: from }), ...inside, pathAt({ path, time: to })];
	// Points in the middle of a stay say nothing.
	return points.filter(({ value, slope }, index) => {
		const [before, after] = [points[index - 1], points[index + 1]];
		const isFlat = (point: PathPoint | undefined) => point === undefined || (Math.abs(point.value - value) < 1e-6 && Math.abs(point.slope) < 1e-9);
		return index === 0 || Math.abs(slope) > 1e-9 || !isFlat(before) || !isFlat(after);
	});
}
