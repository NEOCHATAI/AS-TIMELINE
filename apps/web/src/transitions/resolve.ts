// Which clips take part in a transition, and what each looks like right now.

import { TICKS_PER_SECOND } from "@/wasm";
import type { PackItem } from "@/packs/types";
import type { ParamValues } from "@/params";
import { getTransition } from "./definitions";
import type {
	ElementTransition,
	LayerChange,
	NodeTransitions,
	TransitionFrame,
} from "./types";

interface Clip {
	id: string;
	startTime: number;
	duration: number;
	transitionIn?: ElementTransition;
	transitionOut?: ElementTransition;
}

/** Clips closer than this (in ticks, about 50 ms) count as touching. */
export const ADJACENT_TOLERANCE = 6_000;

export function findPreviousClip<T extends Clip>(
	clips: readonly T[],
	clip: Clip,
): T | undefined {
	return clips.find(
		(other) =>
			other.id !== clip.id &&
			Math.abs(other.startTime + other.duration - clip.startTime) <=
				ADJACENT_TOLERANCE,
	);
}

/** Works out, for the visible clips of one track, who transitions with whom. */
export function linkTrackTransitions(
	clips: readonly Clip[],
): Map<string, NodeTransitions> {
	const linked = new Map<string, NodeTransitions>();
	const entry = (id: string) => {
		const existing = linked.get(id) ?? {};
		linked.set(id, existing);
		return existing;
	};

	for (const clip of clips) {
		const arriving = clip.transitionIn;
		if (!arriving) continue;
		const previous = findPreviousClip(clips, clip);
		const duration = Math.min(
			arriving.duration,
			clip.duration,
			previous?.duration ?? arriving.duration,
		);
		const shared = { type: arriving.type, duration, ...(arriving.params && { params: arriving.params }) };
		entry(clip.id).in = { ...shared, link: clip.id };
		if (previous) {
			entry(previous.id).out = {
				...shared,
				start: clip.startTime,
				paired: true,
				link: clip.id,
			};
		}
	}

	for (const clip of clips) {
		const leaving = clip.transitionOut;
		if (!leaving) continue;
		// A transition into the next clip takes priority over leaving alone.
		if (linked.get(clip.id)?.out) continue;
		const duration = Math.min(leaving.duration, clip.duration);
		entry(clip.id).out = {
			type: leaving.type,
			duration,
			...(leaving.params && { params: leaving.params }),
			start: clip.startTime + clip.duration - duration,
			paired: false,
		};
	}

	return linked;
}

/** Extra time a clip must keep rendering so the next one can arrive over it. */
export function transitionTail(transitions: NodeTransitions | undefined): number {
	const out = transitions?.out;
	// Without its transition (a removed pack) the clip simply ends.
	return out?.paired && getTransition(out.type) ? out.duration : 0;
}

/** This clip's part in a transition that needs both pictures in one shader. */
export interface ShaderTransition {
	item: PackItem;
	params: ParamValues;
	progress: number;
	/** Which picture this clip supplies. */
	side: "from" | "to";
	/** Shared by the two clips of a pair; undefined when there is no other clip. */
	link?: string;
}

export interface ActiveTransition {
	changes: LayerChange[];
	/** Shader transitions running right now, in the order they apply. */
	shaders: ShaderTransition[];
	/** Seconds into the clip, for transitions with moving effects. */
	seconds: number;
	flash?: TransitionFrame["flash"];
}

export function resolveTransitions({
	transitions,
	clipStart,
	time,
}: {
	transitions: NodeTransitions | undefined;
	clipStart: number;
	time: number;
}): ActiveTransition | undefined {
	if (!transitions) return undefined;
	const active: ActiveTransition = {
		changes: [],
		shaders: [],
		seconds: Math.max(0, time - clipStart) / TICKS_PER_SECOND,
	};

	const arriving = transitions.in;
	if (arriving && time < clipStart + arriving.duration) {
		const progress = Math.max(0, (time - clipStart) / arriving.duration);
		const definition = getTransition(arriving.type);
		const frame = definition?.at(progress);
		if (definition?.pack) {
			active.shaders.push({ item: definition.pack, params: arriving.params ?? {}, progress, side: "to", link: arriving.link });
		} else if (frame) {
			active.changes.push(frame.to);
			// The arriving clip draws the colour so it covers both.
			active.flash = frame.flash;
		}
	}

	const leaving = transitions.out;
	if (leaving && time >= leaving.start) {
		const progress = Math.min(1, (time - leaving.start) / leaving.duration);
		const definition = getTransition(leaving.type);
		if (definition?.pack) {
			// Leaving alone, the clip gives way to nothing. That comes before arriving,
			// for a clip so short that it does both at once.
			active.shaders.unshift({
				item: definition.pack,
				params: leaving.params ?? {},
				progress,
				side: "from",
				link: leaving.paired ? leaving.link : undefined,
			});
		} else if (definition && leaving.paired) {
			active.changes.push(definition.at(progress).from);
		} else if (definition) {
			const frame = definition.at(1 - progress);
			active.changes.push(frame.to);
			active.flash = frame.flash ?? active.flash;
		}
	}

	return active.changes.length > 0 || active.shaders.length > 0 ? active : undefined;
}
