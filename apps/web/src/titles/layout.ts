// Turns a template into placed clips for a canvas of any shape. Text is measured,
// then spaced from the top of its capitals to its baseline, the way a designer
// would, and wrapped or made smaller where the canvas is too narrow.

import type { ParamValues } from "@/params";
import { FONT_SIZE_SCALE_REFERENCE } from "@/text/typography";
import type { Anchor, Item, Layer, ShapeItem, StackItem, TextItem, Timing, TitleTemplate } from "./spec";
import type { CanvasSize, TitleClip } from "./types";

const SHRINK_STEPS = [1, 0.92, 0.84, 0.76, 0.68, 0.6, 0.52, 0.45, 0.38];
const BALANCE_STEPS = 12;
/** How much smaller text may get to keep the line breaks it was designed with. */
const KEEP_LINES_DOWN_TO = 0.68;

export interface MeasuredText {
	/** Widest line in pixels. */
	width: number;
	lines: number;
	/** From the middle of a line up to the top of the capitals, and down to the baseline. */
	up: number;
	down: number;
}

export type MeasureText = (args: { params: ParamValues; canvas: CanvasSize }) => MeasuredText;

interface Frame {
	canvas: CanvasSize;
	/** Pixels in 1u. */
	u: number;
	/** Makes everything smaller when a design doesn't fit. */
	scale: number;
	measure: MeasureText;
}

interface Box {
	width: number;
	height: number;
}

type Built =
	| (Box & { kind: "text"; item: TextItem; params: ParamValues; line: number; up: number; down: number; padX: number; padY: number; align: "left" | "center" | "right"; shrunk: boolean })
	| (Box & { kind: "shape"; item: ShapeItem })
	| (Box & { kind: "space" })
	| (Box & { kind: "stack"; item: StackItem; children: Built[]; padX: number; padY: number; gap: number; vertical: boolean; align: "start" | "center" | "end"; unit: number });

export function safeArea(canvas: CanvasSize): { x: number; top: number; bottom: number } {
	const ratio = canvas.width / canvas.height;
	// Phone apps cover the top and, much more, the bottom of tall videos.
	if (ratio < 0.7) return { x: canvas.width * 0.075, top: canvas.height * 0.09, bottom: canvas.height * 0.16 };
	if (ratio < 1.2) return { x: canvas.width * 0.075, top: canvas.height * 0.07, bottom: canvas.height * 0.07 };
	return { x: canvas.width * 0.06, top: canvas.height * 0.085, bottom: canvas.height * 0.085 };
}

const horizontal = (anchor: Anchor): "start" | "center" | "end" => (anchor.endsWith("left") ? "start" : anchor.endsWith("right") ? "end" : "center");
const vertical = (anchor: Anchor): "start" | "center" | "end" => (anchor.startsWith("top") ? "start" : anchor.startsWith("bottom") ? "end" : "center");
const share = { start: 0, center: 0.5, end: 1 } as const;
const textAlignOf = { start: "left", center: "center", end: "right" } as const;

const round = (value: number, digits = 2) => {
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
};

function textParams({
	item,
	em,
	room,
	align,
	frame,
	up,
	down,
}: {
	item: TextItem;
	em: number;
	room: number;
	align: "left" | "center" | "right";
	frame: Frame;
	up: number;
	down: number;
}): ParamValues {
	const { canvas } = frame;
	const leading = item.leading ?? 1.15;
	const { box } = item;
	// Box padding is stored per 15 units of font size and measured from the full line.
	const pad = (pixels: number) => round((pixels / em) * ((15 * canvas.height) / FONT_SIZE_SCALE_REFERENCE), 1);
	return {
		content: item.text,
		fontFamily: item.font,
		fontWeight: item.weight ?? "normal",
		fontStyle: item.italic ? "italic" : "normal",
		fontSize: round((em * FONT_SIZE_SCALE_REFERENCE) / canvas.height, 3),
		color: item.color ?? "#ffffff",
		textAlign: align,
		lineHeight: leading,
		letterSpacing: round(((item.tracking ?? 0) / 100) * em, 1),
		allCaps: item.caps ?? false,
		...(item.fit === "shrink" || item.fit === "free" ? {} : { "textBox.width": Math.floor(room) }),
		...(box
			? {
					"background.enabled": true,
					"background.color": box.color,
					"background.paddingX": pad((box.x / 100) * em),
					"background.paddingY": pad((box.y / 100) * em + (up + down - leading * em) / 2),
					"background.offsetY": round((down - up) / 2, 1),
					"background.cornerRadius": box.radius ?? 0,
					"background.mode": box.perLine ? "line" : "block",
				}
			: {}),
		...item.look,
	};
}

/** Widths that don't depend on a box: the longest line as written, and the longest word. */
function naturalWidths({ item, em, frame }: { item: TextItem; em: number; frame: Frame }): { line: number; word: number } {
	const width = (text: string) => {
		const params = textParams({ item: { ...item, text, fit: "free" }, em, room: 0, align: "left", frame, up: 0, down: 0 });
		return frame.measure({ params, canvas: frame.canvas }).width - Math.max(0, ((item.tracking ?? 0) / 100) * em);
	};
	return { line: width(item.text), word: width(item.text.trim().replace(/\s+/g, "\n")) };
}

function buildText({ item, room: space, align, frame }: { item: TextItem; room: Box; align: "start" | "center" | "end"; frame: Frame }): Built {
	const room = space.width;
	const free = item.fit === "free";
	const { u, scale, measure, canvas } = frame;
	const textAlign = item.align ?? textAlignOf[align];
	const wraps = item.fit === undefined || item.fit === "wrap";
	const measured = (em: number) => {
		const padX = ((item.box?.x ?? 0) / 100) * em;
		const inner = Math.max(1, Math.min(room, (item.max ?? Number.POSITIVE_INFINITY) * u * scale) - padX * 2);
		// Letter spacing also follows the last letter, where it isn't part of the design.
		const slack = Math.max(0, ((item.tracking ?? 0) / 100) * em);
		const at = (boxWidth: number) => ({ item, em, room: boxWidth, align: textAlign, frame });
		const attempt = (boxWidth: number) => measure({ params: textParams({ ...at(boxWidth), up: 0, down: 0 }), canvas });
		let best = attempt(inner + slack);
		let boxWidth = inner + slack;
		if (best.lines > 1 && wraps && best.width <= boxWidth) {
			// Evens the lines out, so the last one isn't a single word. A box narrower than a word would split it.
			const { word } = naturalWidths({ item, em, frame });
			for (let step = 1; step <= BALANCE_STEPS; step++) {
				const narrower = (inner + slack) * (1 - (step / BALANCE_STEPS) * 0.45);
				if (Math.floor(narrower) < word + slack) break;
				const next = attempt(narrower);
				if (next.lines > best.lines || next.width > narrower + 0.5) break;
				best = next;
				boxWidth = narrower;
			}
		}
		const { up, down } = best;
		return { params: textParams({ ...at(boxWidth), up, down }), width: Math.max(0, best.width - slack), lines: best.lines, up, down, padX };
	};

	const designed = item.size * u * scale;
	let em = designed;
	if (!free) {
		const natural = naturalWidths({ item, em, frame });
		const widest = Math.floor(Math.min(room, (item.max ?? Number.POSITIVE_INFINITY) * u * scale));
		const fitting = (width: number) => widest / Math.max(1, width + ((item.box?.x ?? 0) / 50) * em);
		const keepsLines = fitting(natural.line);
		const fits = (keepsLines >= KEEP_LINES_DOWN_TO && item.max === undefined) || !wraps ? keepsLines : fitting(natural.word);
		// A hair under, so rounding can't push the last word onto a new line.
		if (fits < 1) em *= fits * 0.992;
	}
	const result = measured(em);
	const line = em * (item.leading ?? 1.15);
	const padY = ((item.box?.y ?? 0) / 100) * em;
	const width = result.width + result.padX * 2;
	const height = (result.lines - 1) * line + result.up + result.down + padY * 2;
	return {
		kind: "text",
		item,
		params: result.params,
		line,
		up: result.up,
		down: result.down,
		padX: result.padX,
		padY,
		align: textAlign,
		width: free ? Math.min(width, space.width) : width,
		height: free ? Math.min(height, space.height) : height,
		shrunk: !free && em < designed * 0.98,
	};
}

const hasShrunk = (built: Built): boolean => (built.kind === "text" ? built.shrunk : built.kind === "stack" && built.children.some(hasShrunk));

function buildStack({ item, room, align, frame }: { item: StackItem; room: Box; align: "start" | "center" | "end"; frame: Frame }): Built {
	const { u, scale } = frame;
	const [padX, padY] = (item.pad ?? [0, 0]).map((value) => value * u * scale);
	const gap = (item.gap ?? 0) * u * scale;
	const inner = { width: Math.max(1, room.width - padX * 2), height: Math.max(1, room.height - padY * 2) };
	const own = item.align ?? align;

	const arrange = (isColumn: boolean): { children: Built[]; width: number; height: number } => {
		// Children that stretch take what the others leave.
		const stretches = (child: Item) => child.kind === "shape" && (isColumn ? child.width === "fill" : child.height === "fill");
		let left = inner.width - (isColumn ? 0 : gap * (item.children.length - 1));
		const children = item.children.map((child) => {
			if (stretches(child)) return null;
			const built = buildItem({ item: child, room: { width: isColumn ? inner.width : left, height: inner.height }, align: isColumn ? own : "start", frame });
			if (!isColumn) left -= built.width;
			return built;
		});
		const across = Math.max(0, ...children.map((child) => (child ? (isColumn ? child.width : child.height) : 0)));
		const complete = children.map(
			(child, index) =>
				child ??
				buildItem({
					item: item.children[index],
					room: isColumn ? { width: across || inner.width, height: inner.height } : { width: left, height: across || inner.height },
					align: own,
					frame,
				}),
		);
		const along = complete.reduce((sum, child) => sum + (isColumn ? child.height : child.width), 0) + gap * (complete.length - 1);
		const widest = Math.max(across, ...complete.map((child) => (isColumn ? child.width : child.height)));
		return { children: complete, width: isColumn ? widest : along, height: isColumn ? along : widest };
	};

	let isColumn = item.direction === "column";
	let arranged = arrange(isColumn);
	if (!isColumn && item.folds && (arranged.width > inner.width + 1 || arranged.children.some(hasShrunk))) {
		isColumn = true;
		arranged = arrange(true);
	}
	return { kind: "stack", item, vertical: isColumn, align: own, unit: u * scale, padX, padY, gap, children: arranged.children, width: arranged.width + padX * 2, height: arranged.height + padY * 2 };
}

function buildItem({ item, room, align, frame }: { item: Item; room: Box; align: "start" | "center" | "end"; frame: Frame }): Built {
	if (item.kind === "text") return buildText({ item, room, align, frame });
	if (item.kind === "space") return { kind: "space", width: item.width * frame.u * frame.scale, height: item.height * frame.u * frame.scale };
	if (item.kind === "stack") return buildStack({ item, room, align, frame });
	const size = (value: number | "fill", all: number) => (value === "fill" ? all : value * frame.u * frame.scale);
	return { kind: "shape", item, width: size(item.width, room.width), height: size(item.height, room.height) };
}

type Grow = "up" | "down" | "both";

interface Placing {
	canvas: CanvasSize;
	clips: TitleClip[];
	seconds: number;
}

/** Seconds on screen for one item, given when its parents start and leave. */
function clipTiming({ item, start, early, seconds }: { item: Timing; start: number; early: number; seconds: number }): { start: number; duration: number } {
	const from = start + (item.delay ?? 0);
	const until = item.hold === undefined ? seconds - early - (item.early ?? 0) : from + item.hold;
	return { start: round(from, 4), duration: Math.max(0.1, round(Math.min(seconds, until) - from, 4)) };
}

function place({ built, x, y, start, early, grow, into }: { built: Built; x: number; y: number; start: number; early: number; grow: Grow; into: Placing }): void {
	const { canvas, clips, seconds } = into;
	if (built.kind === "space") return;
	if (built.kind === "stack") {
		const from = start + (built.item.delay ?? 0);
		const leave = early + (built.item.early ?? 0);
		const box: Box = { width: built.width, height: built.height };
		for (const behind of built.item.behind ?? []) {
			const width = behind.width === "fill" ? box.width : behind.width * built.unit;
			const height = behind.height === "fill" ? box.height : behind.height * built.unit;
			place({
				built: { kind: "shape", item: behind, width, height },
				x: x + (box.width - width) / 2,
				y: y + (box.height - height) / 2,
				start: from,
				early: leave,
				grow,
				into,
			});
		}
		const texts = built.children.filter((child) => child.kind === "text");
		let along = built.vertical ? y + built.padY : x + built.padX;
		for (const child of built.children) {
			const free = built.vertical ? built.width - built.padX * 2 - child.width : built.height - built.padY * 2 - child.height;
			const across = (built.vertical ? x + built.padX : y + built.padY) + free * share[built.vertical ? built.align : "center"];
			// If someone types more, the first text grows away from the last.
			const childGrow: Grow = !built.vertical || texts.length < 2 ? grow : child === texts[0] ? "up" : child === texts[texts.length - 1] ? "down" : "both";
			place({ built: child, x: built.vertical ? across : along, y: built.vertical ? along : across, start: from, early: leave, grow: childGrow, into });
			along += (built.vertical ? child.height : child.width) + built.gap;
		}
		return;
	}

	const { item } = built;
	const timing = clipTiming({ item, start, early, seconds });
	if (built.kind === "shape") {
		const side = Math.min(canvas.width, canvas.height);
		clips.push({
			type: "graphic",
			definitionId: built.item.shape,
			name: item.name,
			...timing,
			params: {
				...item.look,
				"transform.positionX": round(x + built.width / 2 - canvas.width / 2),
				"transform.positionY": round(y + built.height / 2 - canvas.height / 2),
				"transform.scaleX": round(built.width / side, 5),
				"transform.scaleY": round(built.height / side, 5),
			},
		});
		return;
	}

	const { align, line, up, down, padX, padY } = built;
	const left = align === "left" ? x + padX : align === "right" ? x + built.width - padX : x + built.width / 2;
	// From the capitals back to the full lines, which is what the text's position refers to.
	const top = y + padY + up - line / 2;
	const bottom = y + built.height - padY - down + line / 2;
	const anchorY = grow === "up" ? bottom : grow === "down" ? top : (top + bottom) / 2;
	clips.push({
		type: "text",
		name: item.name,
		...timing,
		params: {
			...built.params,
			verticalAlign: grow === "up" ? "bottom" : grow === "down" ? "top" : "middle",
			"transform.positionX": round(left - canvas.width / 2),
			"transform.positionY": round(anchorY - canvas.height / 2),
		},
	});
}

function placeLayer({ layer, into, measure }: { layer: Layer; into: Placing; measure: MeasureText }) {
	const { canvas } = into;
	const u = Math.min(canvas.width, canvas.height) / 100;
	const safe = layer.bleed ? { x: 0, top: 0, bottom: 0 } : safeArea(canvas);
	const room = {
		width: Math.min(canvas.width - safe.x * 2, (layer.widest ?? 1) * canvas.width),
		height: canvas.height - safe.top - safe.bottom,
	};
	const align = horizontal(layer.at);
	const at = (scale: number) => buildItem({ item: layer.item, room, align, frame: { canvas, u, scale, measure } });
	let built = at(1);
	for (const scale of SHRINK_STEPS.slice(1)) {
		if (built.height <= room.height + 1 && built.width <= room.width + 1) break;
		built = at(scale);
	}
	const [dx, dy] = (layer.offset ?? [0, 0]).map((value) => value * u);
	const down = vertical(layer.at);
	place({
		built,
		x: safe.x + (canvas.width - safe.x * 2 - built.width) * share[align] + dx,
		y: safe.top + (canvas.height - safe.top - safe.bottom - built.height) * share[down] + dy,
		start: 0,
		early: 0,
		grow: down === "start" ? "down" : down === "end" ? "up" : "both",
		into,
	});
}

/** The template's clips for this canvas, back to front. */
export function layoutTitle({ template, canvas, measure }: { template: TitleTemplate; canvas: CanvasSize; measure: MeasureText }): TitleClip[] {
	const into: Placing = { canvas, clips: [], seconds: template.seconds };
	const layers = canvas.height > canvas.width * 1.05 && template.tall ? template.tall : template.layers;
	for (const layer of layers) placeLayer({ layer, into, measure });
	return into.clips;
}
