// Works out where every piece of an animated text is at one moment. A pure
// function of the clip's settings and the time: scrubbing, playback and export
// all get the same answer. Returns null whenever the still picture is right.

import { ease, isEaseName, type EaseName } from "@/motion/easing";
import { hash } from "@/motion/random";
import { fitPhases, numberParam } from "@/motion/resolve-motion";
import type { ParamValues } from "@/params";
import { readableOn } from "../color";
import { buildPieces, type Piece, type TextGeometry } from "./geometry";
import { karaokeAt, readKaraoke, spreadWordTimings, type KaraokeMoment, type KaraokeSettings } from "./karaoke";
import { aroundPoint, IDENTITY, multiply, stateMatrix, transformPoint, type Matrix } from "./matrix";
import { combineStates, getTextEdgePreset, getTextLoopPreset } from "./presets";
import { phaseTiming, pieceProgress, pieceRanks, squeezeTiming, type PhaseTiming } from "./timing";
import { RESTING, type PieceState, type TextEdgePreset, type TextLoopPreset, type TextOrder, type TextUnit } from "./types";

export interface DrawPiece {
	text: string;
	x: number;
	y: number;
	width: number;
	line: number;
	matrix: Matrix;
	opacity: number;
	/** Pixels. */
	blur: number;
	/** A colour laid over the text's own. */
	tint?: { color: string; amount: number };
	/** Recolours the part of the piece between two places, where it rests. */
	fill?: { color: string; left: number; right: number };
	/** Pixels between the red and blue copies. */
	split: number;
	/** Drawn centred on the piece instead of its own text. */
	replace?: string;
	/** Horizontal limits in pixels, where the piece rests. */
	reveal?: { left: number; right: number };
	/** Hides what leaves the piece's line. */
	clip: boolean;
	isSpace: boolean;
}

export interface TextBar {
	left: number;
	right: number;
	y: number;
	height: number;
	color: string;
	radius: number;
	over: boolean;
	matrix: Matrix;
	opacity: number;
}

export interface TextFrame {
	pieces: DrawPiece[];
	bars: TextBar[];
	caret: { x: number; y: number; height: number } | null;
	background: { opacity: number; matrix: Matrix; from: number; to: number };
	/** Changes whenever the picture does. */
	key: string;
}

interface EdgePhase {
	preset: TextEdgePreset;
	unit: TextUnit;
	easing: EaseName;
	order: TextOrder;
	timing: PhaseTiming;
	ranks: number[];
	intensity: number;
	/** Seconds into the arrival; an exit counts back towards 0. */
	at: number;
	seed: number;
}

const UNITS: readonly TextUnit[] = ["char", "word", "line", "all"];
const ORDERS: readonly TextOrder[] = ["forward", "backward", "center", "edges", "random"];
const FINENESS: Record<TextUnit, number> = { char: 0, word: 1, line: 2, all: 2 };

export function hasTextAnimation({ params }: { params: ParamValues }): boolean {
	return Boolean(
		getTextEdgePreset(params.animateIn) || getTextEdgePreset(params.animateOut) || getTextLoopPreset(params.animateLoop),
	);
}

/** Cheap check for whether a text needs cutting into pieces at all. */
export function needsPieces({ params }: { params: ParamValues }): boolean {
	return hasTextAnimation({ params }) || readKaraoke({ params }) !== null || Math.abs(Number(params.curve) || 0) >= 0.5;
}

type Counts = { char: number; word: number; line: number };

function countOf(unit: TextUnit, counts: Counts): number {
	return unit === "all" ? 1 : counts[unit];
}

function indexOf(unit: TextUnit, piece: Piece): number {
	return unit === "all" ? 0 : piece[unit];
}

function readEdge({
	phase,
	params,
	counts,
	total,
}: {
	phase: "animateIn" | "animateOut";
	params: ParamValues;
	counts: Counts;
	total: number;
}): EdgePhase | null {
	const preset = getTextEdgePreset(params[phase]);
	if (!preset) return null;
	const unit = UNITS.find((value) => value === params[`${phase}.unit`]) ?? preset.unit;
	const order = ORDERS.find((value) => value === params[`${phase}.order`]) ?? preset.order ?? "forward";
	const chosenEase = params[`${phase}.ease`];
	const seed = numberParam({ params, key: "animate.seed", fallback: 1 }) * 7 + (phase === "animateOut" ? 3 : 0);
	const { ranks, steps } = pieceRanks({ count: countOf(unit, counts), order, seed });
	return {
		preset,
		unit,
		order,
		easing: isEaseName(chosenEase) ? chosenEase : preset.ease,
		ranks,
		intensity: numberParam({ params, key: `${phase}.intensity`, fallback: 100 }) / 100,
		timing: phaseTiming({
			each: preset.each,
			gap: preset.gap,
			steps,
			stagger: numberParam({ params, key: `${phase}.stagger`, fallback: 100 }) / 100,
			chosen: numberParam({ params, key: `${phase}.duration`, fallback: 0 }),
			longest: total * 0.6,
		}),
		at: 0,
		seed,
	};
}

function edgeState({ phase, piece }: { phase: EdgePhase; piece: Piece }): Partial<PieceState> {
	const index = indexOf(phase.unit, piece);
	const raw = pieceProgress({ seconds: phase.at, rank: phase.ranks[index] ?? 0, timing: phase.timing });
	if (raw >= 1) return {};
	return phase.preset.at({
		p: ease({ name: phase.easing, progress: raw }),
		raw,
		seconds: phase.at,
		index,
		count: phase.ranks.length,
		intensity: phase.intensity,
		text: piece.text,
		random: (salt = 0) => hash({ seed: phase.seed, index, salt }),
		signed: (salt = 0) => hash({ seed: phase.seed, index, salt }) * 2 - 1,
	});
}

/** Letter spacing grows from the side the text is aligned to. */
function trackingShift({ piece, align, em, tracking }: { piece: Piece; align: TextGeometry["align"]; em: number; tracking: number }): number {
	if (tracking === 0) return 0;
	const anchor = align === "left" ? 0 : align === "right" ? piece.slots - 1 : (piece.slots - 1) / 2;
	return tracking * em * (piece.slot - anchor);
}

interface Layer {
	unit: TextUnit;
	state: Partial<PieceState>;
}

export function resolveTextFrame({
	params,
	localTime,
	duration,
	sourceTime,
	geometry,
	ticksPerSecond = 120_000,
}: {
	params: ParamValues;
	/** Ticks since the clip started. */
	localTime: number;
	duration: number;
	/** Ticks since the text's own beginning: differs from localTime once a clip has been cut. */
	sourceTime?: number;
	geometry: TextGeometry;
	ticksPerSecond?: number;
}): TextFrame | null {
	const seconds = Math.max(0, localTime) / ticksPerSecond;
	const total = Math.max(0.001, duration / ticksPerSecond);
	const loop = getTextLoopPreset(params.animateLoop);
	const karaoke = readKaraoke({ params });
	const bent = Math.abs(geometry.curve) >= 0.5;

	const { counts } = buildPieces({ geometry, unit: "line" });
	const exact = countPieces(geometry, counts);
	const arriving = readEdge({ phase: "animateIn", params, counts: exact, total });
	const leaving = readEdge({ phase: "animateOut", params, counts: exact, total });
	const fitted = fitPhases({ enter: arriving?.timing.total ?? 0, exit: leaving?.timing.total ?? 0, duration: total });
	const edges: EdgePhase[] = [];
	if (arriving && seconds < fitted.enter) {
		edges.push({ ...arriving, timing: squeezeTiming({ timing: arriving.timing, total: fitted.enter }), at: seconds });
	}
	if (leaving && seconds > total - fitted.exit) {
		edges.push({ ...leaving, timing: squeezeTiming({ timing: leaving.timing, total: fitted.exit }), at: total - seconds });
	}
	if (edges.length === 0 && !loop && !karaoke && !bent) return null;

	const moment = karaoke ? spokenAt({ karaoke, geometry, seconds: (sourceTime ?? localTime) / ticksPerSecond, total }) : null;
	const units: TextUnit[] = [...edges.map(({ unit }) => unit), ...(loop ? [loopUnit(params, loop)] : []), ...(karaoke ? (["word"] as const) : [])];
	const finest = Math.min(2, ...units.map((unit) => FINENESS[unit]));
	const { pieces } = buildPieces({ geometry, unit: finest === 0 ? "char" : finest === 1 ? "word" : "line" });

	const centers = unitCenters({ pieces, geometry });
	const accent = typeof params["animate.color"] === "string" ? params["animate.color"] : "#ffd60a";
	const { em } = geometry;
	const drawn: DrawPiece[] = [];
	const sweeps = bent ? [] : edges.flatMap((phase) => sweepBars({ phase, geometry, color: accent }));
	const textColor = typeof params.color === "string" ? params.color : "#ffffff";
	const onBar = readableOn({ color: textColor, background: accent });
	let whole: PieceState = RESTING;

	for (const piece of pieces) {
		const layers: Layer[] = edges.map((phase) => ({ unit: phase.unit, state: edgeState({ phase, piece }) }));
		if (loop) layers.push({ unit: loopUnit(params, loop), state: loopState({ loop, params, piece, counts: exact, seconds, unit: loopUnit(params, loop) }) });
		if (karaoke && moment) layers.push({ unit: "word", state: karaokeState({ karaoke, moment, word: piece.word }) });

		const byUnit: Record<TextUnit, PieceState> = { all: RESTING, line: RESTING, word: RESTING, char: RESTING };
		let look: PieceState = RESTING;
		for (const { unit, state } of layers) {
			byUnit[unit] = combineStates(byUnit[unit], state);
			look = combineStates(look, state);
		}
		whole = byUnit.all;

		const middle = { x: piece.x + piece.width / 2, y: piece.y };
		let matrix = stateMatrix({ state: byUnit.all, em, ...centers.all });
		matrix = multiply(matrix, stateMatrix({ state: byUnit.line, em, ...centers.line[piece.line] }));
		matrix = multiply(matrix, stateMatrix({ state: byUnit.word, em, ...centers.word[piece.word] }));
		matrix = multiply(matrix, piece.bend);
		const shift = trackingShift({ piece, align: geometry.align, em, tracking: look.tracking });
		if (shift !== 0) matrix = multiply(matrix, aroundPoint({ dx: shift, dy: 0, ...middle }));
		matrix = multiply(matrix, stateMatrix({ state: byUnit.char, em, ...middle }));

		const line = geometry.lines[piece.line];
		const reveal =
			look.revealFrom > 0 || look.revealTo < 1
				? { left: line.left + line.width * look.revealFrom, right: line.left + line.width * look.revealTo }
				: undefined;
		drawn.push({
			text: piece.text,
			x: piece.x,
			y: piece.y,
			width: piece.width,
			line: piece.line,
			matrix,
			opacity: reveal && reveal.right <= reveal.left ? 0 : look.opacity,
			blur: look.blur * em,
			tint: pieceTint({ look, accent, karaoke, moment, word: piece.word }),
			fill:
				karaoke?.mode === "fill" && moment?.word === piece.word
					? { color: karaoke.color, left: piece.x, right: piece.x + piece.width * moment.said }
					: onBar === textColor
						? undefined
						: barBehind({ sweeps, piece, color: onBar }),
			split: look.split * em,
			replace: look.replace,
			reveal: bent ? undefined : reveal,
			clip: !bent && edges.some((phase) => phase.preset.clip),
			isSpace: piece.isSpace,
		});
	}

	return {
		pieces: drawn,
		bars: [
			...sweeps.map(({ bar }) => bar),
			...(karaoke?.mode === "box" && moment ? wordBox({ karaoke, moment, pieces, drawn, em }) : []),
		],
		caret: caretAt({ edges, pieces, drawn, em }),
		background: backgroundAt({ edges, whole, geometry, centers }),
		key: frameKey({ moving: edges.length > 0 || Boolean(loop), localTime, karaoke, moment }),
	};
}

/** Whole-line pieces don't say how many letters there are, so count them here. */
function countPieces(geometry: TextGeometry, counts: Counts): Counts {
	let char = 0;
	for (const line of geometry.lines) for (const cluster of line.clusters) if (!cluster.isSpace) char++;
	return { ...counts, char: Math.max(1, char) };
}

function loopUnit(params: ParamValues, loop: TextLoopPreset): TextUnit {
	return UNITS.find((value) => value === params["animateLoop.unit"]) ?? loop.unit;
}

function loopState({
	loop,
	params,
	piece,
	counts,
	seconds,
	unit,
}: {
	loop: TextLoopPreset;
	params: ParamValues;
	piece: Piece;
	counts: Counts;
	seconds: number;
	unit: TextUnit;
}): Partial<PieceState> {
	const index = indexOf(unit, piece);
	const count = countOf(unit, counts);
	const seed = numberParam({ params, key: "animate.seed", fallback: 1 }) * 11;
	return loop.at({
		seconds: (seconds * numberParam({ params, key: "animateLoop.speed", fallback: 100 })) / 100,
		index,
		count,
		across: count > 1 ? index / (count - 1) : 0.5,
		spread: numberParam({ params, key: "animateLoop.stagger", fallback: 100 }) / 100,
		intensity: numberParam({ params, key: "animateLoop.intensity", fallback: 100 }) / 100,
		seed,
		random: (salt = 0) => hash({ seed, index, salt }),
	});
}

function spokenAt({
	karaoke,
	geometry,
	seconds,
	total,
}: {
	karaoke: KaraokeSettings;
	geometry: TextGeometry;
	seconds: number;
	total: number;
}): KaraokeMoment {
	const words = geometry.lines.flatMap((line) => {
		const texts: string[] = [];
		for (const { text, word, isSpace } of line.clusters) if (!isSpace) texts[word] = (texts[word] ?? "") + text;
		return texts.map((text) => text ?? "");
	});
	// Edited captions can have more words than the transcript timed; share the clip evenly then.
	const timings = karaoke.timings.length === words.length ? karaoke.timings : spreadWordTimings({ words, duration: total });
	return karaokeAt({ timings, seconds });
}

function karaokeState({ karaoke, moment, word }: { karaoke: KaraokeSettings; moment: KaraokeMoment; word: number }): Partial<PieceState> {
	const settle = ease({ name: "back-out", progress: moment.arrived });
	if (karaoke.mode === "pop" && word === moment.word) {
		// Little enough that a long word stays clear of its neighbours.
		const scale = 1 + 0.07 * settle;
		return { scaleX: scale, scaleY: scale, y: -0.05 * settle };
	}
	if (karaoke.mode === "reveal") {
		if (word > moment.word) return { opacity: 0 };
		if (word === moment.word && moment.arrived < 1) return { scaleX: 0.7 + 0.3 * settle, scaleY: 0.7 + 0.3 * settle, opacity: moment.arrived };
	}
	return {};
}

function pieceTint({
	look,
	accent,
	karaoke,
	moment,
	word,
}: {
	look: PieceState;
	accent: string;
	karaoke: KaraokeSettings | null;
	moment: KaraokeMoment | null;
	word: number;
}): DrawPiece["tint"] {
	if (karaoke && moment) {
		const spoken = karaoke.mode === "fill" ? word < moment.word : word === moment.word;
		if (spoken && karaoke.mode !== "none") return { color: karaoke.color, amount: 1 };
	}
	if (look.hue !== undefined) return { color: `hsl(${Math.round(((look.hue % 360) + 360) % 360)},95%,62%)`, amount: 1 };
	return look.accent > 0.001 ? { color: accent, amount: look.accent } : undefined;
}

function unitCenters({ pieces, geometry }: { pieces: Piece[]; geometry: TextGeometry }) {
	const { block } = geometry;
	const spans: Array<{ left: number; right: number; y: number; bend: Matrix }> = [];
	for (const { word, x, width, y, isSpace, bend } of pieces) {
		if (isSpace) continue;
		const span = spans[word];
		if (span) {
			span.left = Math.min(span.left, x);
			span.right = Math.max(span.right, x + width);
		} else {
			spans[word] = { left: x, right: x + width, y, bend };
		}
	}
	return {
		all: { x: block.left + block.width / 2, y: block.top + block.height / 2 },
		line: geometry.lines.map(({ left, width, y }) => ({ x: left + width / 2, y })),
		word: spans.map(({ left, right, y, bend }) => transformPoint({ matrix: bend, x: (left + right) / 2, y })),
	};
}

/** The part of a piece that has a coloured bar behind it, to be drawn in a readable colour. */
function barBehind({ sweeps, piece, color }: { sweeps: SweepBar[]; piece: Piece; color: string }): DrawPiece["fill"] {
	const behind = sweeps.find(({ line, bar }) => line === piece.line && !bar.over);
	return behind ? { color, left: behind.bar.left, right: behind.bar.right } : undefined;
}

interface SweepBar {
	line: number;
	bar: TextBar;
}

function sweepBars({ phase, geometry, color }: { phase: EdgePhase; geometry: TextGeometry; color: string }): SweepBar[] {
	const { bar } = phase.preset;
	if (!bar) return [];
	return geometry.lines.flatMap((line, index) => {
		const rank = phase.unit === "line" ? (phase.ranks[index] ?? 0) : 0;
		const at = bar(pieceProgress({ seconds: phase.at, rank, timing: phase.timing }));
		if (!at || line.width <= 0) return [];
		const pad = geometry.em * 0.14;
		const left = line.left - pad;
		const width = line.width + pad * 2;
		return [
			{
				line: index,
				bar: {
					left: left + width * at.from,
					right: left + width * at.to,
					y: line.y,
					height: geometry.em * 1.12,
					color,
					radius: 0,
					over: at.over,
					matrix: IDENTITY,
					opacity: 1,
				},
			},
		];
	});
}

function wordBox({
	karaoke,
	moment,
	pieces,
	drawn,
	em,
}: {
	karaoke: KaraokeSettings;
	moment: KaraokeMoment;
	pieces: Piece[];
	drawn: DrawPiece[];
	em: number;
}): TextBar[] {
	const found = pieces.flatMap((piece, index) => (piece.word === moment.word && !piece.isSpace ? [index] : []));
	if (found.length === 0) return [];
	const left = Math.min(...found.map((index) => pieces[index].x));
	const right = Math.max(...found.map((index) => pieces[index].x + pieces[index].width));
	const y = pieces[found[0]].y;
	const pop = 0.8 + 0.2 * ease({ name: "back-out", progress: moment.arrived });
	const grow = aroundPoint({ dx: 0, dy: 0, scaleX: pop, scaleY: pop, x: (left + right) / 2, y });
	return [
		{
			left: left - em * 0.16,
			right: right + em * 0.16,
			y,
			height: em * 1.22,
			color: karaoke.boxColor,
			radius: em * 0.2,
			over: false,
			matrix: multiply(drawn[found[0]].matrix, grow),
			opacity: drawn[found[0]].opacity,
		},
	];
}

function caretAt({ edges, pieces, drawn, em }: { edges: EdgePhase[]; pieces: Piece[]; drawn: DrawPiece[]; em: number }): TextFrame["caret"] {
	if (!edges.some(({ preset }) => preset.caret)) return null;
	let last = -1;
	for (let index = 0; index < pieces.length; index++) if (!pieces[index].isSpace && drawn[index].opacity > 0) last = index;
	const at = pieces[Math.max(0, last)];
	if (!at) return null;
	return { x: last === -1 ? at.x : at.x + at.width + em * 0.06, y: at.y, height: em * 0.95 };
}

function backgroundAt({
	edges,
	whole,
	geometry,
	centers,
}: {
	edges: EdgePhase[];
	whole: PieceState;
	geometry: TextGeometry;
	centers: { all: { x: number; y: number } };
}): TextFrame["background"] {
	let opacity = whole.opacity;
	let to = 1;
	for (const phase of edges) {
		if (phase.unit === "all") continue;
		const mode = phase.preset.background ?? "fade";
		if (mode === "wipe") {
			to = Math.min(to, ease({ name: "expo-out", progress: phase.at / Math.min(phase.timing.total, 0.7) }));
		} else if (mode === "fade") {
			opacity *= ease({ name: "sine-out", progress: phase.at / Math.min(phase.timing.total, 0.3) });
		}
	}
	return { opacity, matrix: stateMatrix({ state: whole, em: geometry.em, ...centers.all }), from: 0, to };
}

function frameKey({
	moving,
	localTime,
	karaoke,
	moment,
}: {
	moving: boolean;
	localTime: number;
	karaoke: KaraokeSettings | null;
	moment: KaraokeMoment | null;
}): string {
	if (moving) return `t${localTime}`;
	if (!karaoke || !moment) return "bent";
	// Between words nothing moves, so the picture can be reused.
	const settling = moment.arrived < 1 && ["pop", "box", "reveal"].includes(karaoke.mode);
	const filling = karaoke.mode === "fill" && moment.said < 1;
	return `w${moment.word}${settling ? `a${moment.arrived.toFixed(3)}` : ""}${filling ? `s${moment.said.toFixed(3)}` : ""}`;
}
