// A template as a small text file (.astemplate). It can come from anyone, so it is
// read as plain data against what the app knows: every type and setting must exist
// and be in range. There are no addresses, paths, code or media in it.

import type { NumberParamDefinition, ParamDefinition, ParamValue, ParamValues } from "@/params";
import { type CanvasSize, type Cell, type EffectStep, type FrameMask, type MaskKind, type PlanGraphic, type PlanOver, type PlanTransition, TemplateError } from "../types";

export const TEMPLATE_EXTENSION = "astemplate";
export const TEMPLATE_KIND = "as-timeline-template";
export const TEMPLATE_VERSION = 1;

export const MOST_BYTES = 1024 * 1024;
export const MOST_SLOTS = 200;
export const MOST_GRAPHICS = 400;
const MOST_OVER = 20;
const MOST_EFFECTS = 16;
const MOST_LANES = 60;
/** One hour. */
const LONGEST = 3600;
const MOST_WORDS = 2000;
/** Curves and colour tables are written as text and are longer than words. */
const MOST_TEXT = 200_000;

/** A place for one of the person's clips. Times are in seconds. */
export interface SavedSlot {
	/** Slots with the same number showed the same clip. */
	clip: number;
	lane: number;
	start: number;
	seconds: number;
	cell: Cell;
	rotate: number;
	mask?: FrameMask;
	/** Motion, opacity and other settings that don't depend on the clip. */
	look: ParamValues;
	effects: EffectStep[];
	transitionIn?: PlanTransition;
	transitionOut?: PlanTransition;
	isMuted: boolean;
}

export interface TemplateFile {
	kind: typeof TEMPLATE_KIND;
	version: typeof TEMPLATE_VERSION;
	name: string;
	/** The canvas it was made on. Texts and shapes are measured in it. */
	canvas: CanvasSize;
	slots: SavedSlot[];
	graphics: PlanGraphic[];
	over: PlanOver[];
}

/** What this app can do, by type. Null for what it doesn't have. */
export interface Vocabulary {
	clip: readonly ParamDefinition[];
	text: readonly ParamDefinition[];
	shape(id: string): readonly ParamDefinition[] | null;
	effect(type: string): readonly ParamDefinition[] | null;
	transition(type: string): readonly ParamDefinition[] | null;
}

export const MASK_KINDS: readonly MaskKind[] = ["rectangle", "ellipse", "heart", "diamond", "star"];

const range = (key: string, min: number, max: number): ParamDefinition => ({ key, label: key, type: "number", default: 0, min, max, step: 0.01 });
export const MASK_PARAMS: readonly ParamDefinition[] = [
	range("centerX", -10, 10),
	range("centerY", -10, 10),
	range("width", 0, 20),
	range("height", 0, 20),
	range("rotation", -360, 360),
	range("scale", 0, 50),
	range("feather", 0, 1000),
	range("strokeWidth", 0, 1000),
	{ key: "strokeColor", label: "strokeColor", type: "color", default: "#ffffff" },
	{ key: "inverted", label: "inverted", type: "boolean", default: false },
	{ key: "strokeAlign", label: "strokeAlign", type: "select", default: "center", options: ["inside", "center", "outside"].map((value) => ({ value, label: value })) },
];

const COLOR = /^(?:#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d.,%/ ]{1,60}\)|transparent)$/i;
const FONT = /^[\p{L}\p{N} .&'+_-]{1,80}$/u;

/** The limits of a number as it is stored. Sliders can show it differently, in percent for example. */
function limitsOf({ min, max = 1_000_000, displayMultiplier = 1 }: NumberParamDefinition): { min: number; max: number } {
	return { min: min / displayMultiplier, max: max / displayMultiplier };
}

/** The value if it may be used for a setting, otherwise undefined. */
function allowed({ definition, value }: { definition: ParamDefinition; value: unknown }): ParamValue | undefined {
	switch (definition.type) {
		case "number": {
			const { min, max } = limitsOf(definition);
			return typeof value === "number" && value >= min && value <= max ? value : undefined;
		}
		case "boolean":
			return typeof value === "boolean" ? value : undefined;
		case "color":
			return typeof value === "string" && COLOR.test(value) ? value : undefined;
		case "select":
			return definition.options.find((option) => option.value === value)?.value;
		case "font":
			return typeof value === "string" && FONT.test(value) ? value : undefined;
		case "text":
			return typeof value === "string" && value.length <= (definition.key === "content" ? MOST_WORDS : MOST_TEXT) ? value : undefined;
	}
}

const damaged = (what: string) => new TemplateError(`This template can't be used: ${what}.`);

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown, what: string, known: readonly string[]): Fields {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw damaged(`${what} is missing or damaged`);
	const extra = Object.keys(value).find((key) => !known.includes(key));
	if (extra !== undefined) throw damaged(`${what} has something unknown in it (“${extra.slice(0, 40)}”)`);
	return value as Fields;
}

function listOf(value: unknown, what: string, most: number): unknown[] {
	if (!Array.isArray(value)) throw damaged(`${what} are missing`);
	if (value.length > most) throw damaged(`it has more than ${most} ${what}`);
	return value;
}

function numberOf(value: unknown, what: string, min: number, max: number): number {
	if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw damaged(`${what} is out of range`);
	return value;
}

function wholeOf(value: unknown, what: string, max: number): number {
	const number = numberOf(value, what, 0, max);
	if (!Number.isInteger(number)) throw damaged(`${what} is out of range`);
	return number;
}

function wordsOf(value: unknown, what: string, most: number): string {
	if (typeof value !== "string" || !value.trim() || value.length > most) throw damaged(`${what} is missing or too long`);
	return value.replace(/\p{Cc}/gu, " ").trim();
}

function paramsOf({ value, definitions, what }: { value: unknown; definitions: readonly ParamDefinition[]; what: string }): ParamValues {
	const given = fieldsOf(value, `the settings of ${what}`, definitions.map(({ key }) => key));
	return Object.fromEntries(
		definitions.flatMap((definition): Array<[string, ParamValue]> => {
			if (!Object.hasOwn(given, definition.key)) return [];
			const setting = allowed({ definition, value: given[definition.key] });
			if (setting === undefined) throw damaged(`“${definition.label}” of ${what} is out of range`);
			return [[definition.key, setting]];
		}),
	);
}

function transitionOf(value: unknown, vocabulary: Vocabulary): PlanTransition | undefined {
	if (value === undefined) return undefined;
	const { type, seconds, params } = fieldsOf(value, "a transition", ["type", "seconds", "params"]);
	const name = wordsOf(type, "a transition's name", 200);
	const definitions = vocabulary.transition(name);
	if (!definitions) throw damaged(`it needs the transition “${name}”, which isn't installed`);
	return { type: name, seconds: numberOf(seconds, "a transition's length", 0, 60), ...(params === undefined ? {} : { params: paramsOf({ value: params, definitions, what: name }) }) };
}

function stepOf({ type, params }: Fields, vocabulary: Vocabulary): EffectStep {
	const name = wordsOf(type, "an effect's name", 200);
	const definitions = vocabulary.effect(name);
	if (!definitions) throw damaged(`it needs the effect “${name}”, which isn't installed`);
	return { type: name, params: paramsOf({ value: params, definitions, what: name }) };
}

const effectsOf = (value: unknown, vocabulary: Vocabulary) => listOf(value, "effects", MOST_EFFECTS).map((step) => stepOf(fieldsOf(step, "an effect", ["type", "params"]), vocabulary));

const timesOf = ({ start, seconds }: Fields) => ({ start: numberOf(start, "a start time", 0, LONGEST), seconds: numberOf(seconds, "a length", 0.01, LONGEST) });

function transitionsOf({ transitionIn, transitionOut }: Fields, vocabulary: Vocabulary) {
	const arrives = transitionOf(transitionIn, vocabulary);
	const leaves = transitionOf(transitionOut, vocabulary);
	return { ...(arrives ? { transitionIn: arrives } : {}), ...(leaves ? { transitionOut: leaves } : {}) };
}

function maskOf(value: unknown): FrameMask {
	const { type, params } = fieldsOf(value, "a mask", ["type", "params"]);
	const kind = MASK_KINDS.find((known) => known === type);
	if (!kind) throw damaged("it has a mask this app doesn't know");
	return { type: kind, params: paramsOf({ value: params, definitions: MASK_PARAMS, what: "a mask" }) };
}

function slotOf(value: unknown, vocabulary: Vocabulary): SavedSlot {
	const slot = fieldsOf(value, "a place for a clip", ["clip", "lane", "start", "seconds", "cell", "rotate", "mask", "look", "effects", "transitionIn", "transitionOut", "isMuted"]);
	const cell = fieldsOf(slot.cell, "the place of a clip", ["x", "y", "width", "height"]);
	if (typeof slot.isMuted !== "boolean") throw damaged("a clip's sound setting is damaged");
	return {
		clip: wholeOf(slot.clip, "a clip's number", MOST_SLOTS),
		lane: wholeOf(slot.lane, "a clip's track", MOST_LANES),
		...timesOf(slot),
		cell: { x: numberOf(cell.x, "a position", -5, 5), y: numberOf(cell.y, "a position", -5, 5), width: numberOf(cell.width, "a size", 0.005, 10), height: numberOf(cell.height, "a size", 0.005, 10) },
		rotate: numberOf(slot.rotate, "a rotation", -360, 360),
		...(slot.mask === undefined ? {} : { mask: maskOf(slot.mask) }),
		look: paramsOf({ value: slot.look, definitions: vocabulary.clip, what: "a clip" }),
		effects: effectsOf(slot.effects, vocabulary),
		...transitionsOf(slot, vocabulary),
		isMuted: slot.isMuted,
	};
}

function graphicOf(value: unknown, vocabulary: Vocabulary): PlanGraphic {
	const graphic = fieldsOf(value, "a title", ["type", "definitionId", "name", "start", "seconds", "params", "lane", "effects", "transitionIn", "transitionOut"]);
	const name = wordsOf(graphic.name, "a title's name", 200);
	const rest = { name, ...timesOf(graphic), lane: wholeOf(graphic.lane, "a title's track", MOST_LANES), effects: effectsOf(graphic.effects, vocabulary), ...transitionsOf(graphic, vocabulary) };
	if (graphic.type === "text" && graphic.definitionId === undefined) return { type: "text", ...rest, params: paramsOf({ value: graphic.params, definitions: vocabulary.text, what: "a text" }) };
	const shape = typeof graphic.definitionId === "string" ? vocabulary.shape(graphic.definitionId) : null;
	if (graphic.type !== "graphic" || typeof graphic.definitionId !== "string" || !shape) throw damaged("it has a kind of clip this app doesn't know");
	return { type: "graphic", definitionId: graphic.definitionId, ...rest, params: paramsOf({ value: graphic.params, definitions: shape, what: "a shape" }) };
}

/** Throws a TemplateError that says in plain words what is wrong. */
export function readTemplateFile({ text, vocabulary }: { text: string; vocabulary: Vocabulary }): TemplateFile {
	if (text.length > MOST_BYTES) throw damaged("the file is too big");
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new TemplateError("This isn't a template file.");
	}
	if (typeof data !== "object" || data === null || (data as Fields).kind !== TEMPLATE_KIND) throw new TemplateError("This isn't a template file.");
	const version = (data as Fields).version;
	if (typeof version === "number" && version > TEMPLATE_VERSION) throw new TemplateError("This template was made with a newer version of the app. Update the app to use it.");
	if (version !== TEMPLATE_VERSION) throw damaged("its version is unknown");

	const file = fieldsOf(data, "the file", ["kind", "version", "name", "canvas", "slots", "graphics", "over"]);
	const canvas = fieldsOf(file.canvas, "the canvas", ["width", "height"]);
	const slots = listOf(file.slots, "places for clips", MOST_SLOTS).map((slot) => slotOf(slot, vocabulary));
	if (slots.length === 0) throw damaged("it has no places for clips");
	return {
		kind: TEMPLATE_KIND,
		version: TEMPLATE_VERSION,
		name: wordsOf(file.name, "its name", 80),
		canvas: { width: numberOf(canvas.width, "the canvas", 16, 16_384), height: numberOf(canvas.height, "the canvas", 16, 16_384) },
		slots,
		graphics: listOf(file.graphics, "titles", MOST_GRAPHICS).map((graphic) => graphicOf(graphic, vocabulary)),
		over: listOf(file.over, "effects over the edit", MOST_OVER).map((value) => {
			const step = fieldsOf(value, "an effect", ["type", "params", "start", "seconds"]);
			return { ...stepOf(step, vocabulary), ...timesOf(step) };
		}),
	};
}

export const writeTemplateFile = (file: TemplateFile): string => JSON.stringify(file);

/** Only the settings the app knows, so what is saved can always be read again. */
export function knownParams({ params, definitions }: { params: ParamValues; definitions: readonly ParamDefinition[] }): ParamValues {
	return Object.fromEntries(
		definitions.flatMap((definition): Array<[string, ParamValue]> => {
			if (!Object.hasOwn(params, definition.key)) return [];
			const value = params[definition.key];
			if (definition.type === "number" && typeof value === "number" && Number.isFinite(value)) {
				const { min, max } = limitsOf(definition);
				return [[definition.key, Math.min(max, Math.max(min, value))]];
			}
			const known = allowed({ definition, value });
			return known === undefined ? [] : [[definition.key, known]];
		}),
	);
}
