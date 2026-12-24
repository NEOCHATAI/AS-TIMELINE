import type { GpuEffectInstance } from "@/effects/types";
import type { PackItem } from "@/packs/types";
import type { ParamDefinition, ParamValues } from "@/params";
import type { MediaTime } from "@/wasm";

/** Saved on a clip: how it arrives (transitionIn) or leaves (transitionOut). */
export interface ElementTransition {
	type: string;
	duration: MediaTime;
	/** Settings of a transition that has any; missing ones use their default. */
	params?: ParamValues;
}

export type MaskShape =
	| { kind: "wipe"; direction: "left" | "right" | "up" | "down"; amount: number }
	| { kind: "circle"; amount: number; inverted?: boolean }
	| { kind: "clock"; amount: number }
	| { kind: "blinds"; amount: number };

/** How one clip's layer differs from normal at a point in a transition. */
export interface LayerChange {
	/** Offset as a fraction of the canvas width / height. */
	dx?: number;
	dy?: number;
	scale?: number;
	rotate?: number;
	opacity?: number;
	/** 0-100, same scale as the blur effect. */
	blur?: number;
	mask?: MaskShape;
	effects?: Array<Omit<GpuEffectInstance, "time">>;
}

export interface TransitionFrame {
	/** The clip being left, drawn underneath. */
	from: LayerChange;
	/** The clip arriving, drawn on top. */
	to: LayerChange;
	/** Colour laid over both, for dips and flashes. */
	flash?: { color: string; opacity: number };
}

export interface TransitionDefinition {
	type: string;
	name: string;
	/** `progress` runs from 0 to 1. */
	at(progress: number): TransitionFrame;
	category?: string;
	keywords?: string[];
	/** The moment a gallery shows at rest; half way when left out. */
	poster?: number;
	params?: ParamDefinition[];
	/** A shader that mixes both pictures itself; `at` then changes nothing. */
	pack?: PackItem;
}

/** The transitions that apply to one rendered clip (times are ticks). */
export interface NodeTransitions {
	in?: { type: string; duration: number; params?: ParamValues; /** Same on both clips of a pair. */ link?: string };
	/**
	 * `paired` means the next clip is arriving over this one, which keeps
	 * playing past its end. Otherwise this clip leaves on its own.
	 */
	out?: { type: string; duration: number; start: number; paired: boolean; params?: ParamValues; link?: string };
}
