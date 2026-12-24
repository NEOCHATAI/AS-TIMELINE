"use client";

import { useMemo, useRef } from "react";
import { effectsRegistry } from "@/effects";
import type { Effect } from "@/effects/types";
import { useEditor } from "@/editor/use-editor";
import type { ParamValue, ParamValues } from "@/params";
import { buildDefaultParamValues } from "@/params/registry";
import type { TimelineElement } from "@/timeline";
import { clipsAt } from "@/timeline/edit-targets";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import { generateUUID } from "@/utils/id";
import { insertInOrder, isGradable } from "./grade-effects";
import { GRADE_ORDER, type GradeStep } from "./presets";

/**
 * The clip being graded (the selected one, else the picture under the playhead)
 * and its colour tools. Tools appear on the clip the first time you touch them.
 */
export function useGrade() {
	const editor = useEditor();
	const { selectedElements } = useElementSelection();
	useEditor((e) => e.timeline.getPreviewTracks());
	const underPlayhead = useEditor((e) => {
		const tracks = e.scenes.getActiveSceneOrNull()?.tracks;
		if (!tracks) return "";
		const refs = clipsAt({ tracks, time: e.playback.getCurrentTime() + 1 });
		const find = refs.find((ref) =>
			[...tracks.overlay, tracks.main].some(
				(track) => track.id === ref.trackId && isGradable(track.elements.find((item) => item.id === ref.elementId) as TimelineElement),
			),
		);
		return find ? `${find.trackId}|${find.elementId}` : "";
	});
	// A tool added during a drag keeps one id until it is saved.
	const pendingIds = useRef(new Map<string, string>());

	const tracks = editor.timeline.getPreviewTracks();
	const lookUp = (trackId: string, elementId: string) => {
		const element = [...(tracks?.overlay ?? []), ...(tracks ? [tracks.main] : [])]
			.find((track) => track.id === trackId)
			?.elements.find((item) => item.id === elementId) as TimelineElement | undefined;
		return isGradable(element) ? { trackId, element } : null;
	};
	const targets = selectedElements.map((ref) => lookUp(ref.trackId, ref.elementId)).filter((item) => item !== null);
	if (targets.length === 0 && underPlayhead) {
		const [trackId, elementId] = underPlayhead.split("|");
		const found = lookUp(trackId, elementId);
		if (found) targets.push(found);
	}
	const target = targets[0] ?? null;
	const effects = target?.element.effects ?? [];

	const defaults = useMemo(() => {
		const cache = new Map<string, ParamValues>();
		return (type: string) => {
			let values = cache.get(type);
			if (!values) {
				values = buildDefaultParamValues(effectsRegistry.get(type).params);
				cache.set(type, values);
			}
			return values;
		};
	}, []);

	const get = (type: string): ParamValues => ({
		...defaults(type),
		...effects.find((effect) => effect.type === type)?.params,
	});

	const write = (update: (current: Effect[]) => Effect[]) => {
		editor.timeline.previewElements({
			updates: targets.map(({ trackId, element }) => ({
				trackId,
				elementId: element.id,
				updates: { effects: update(element.effects ?? []) } as Partial<TimelineElement>,
			})),
		});
	};

	const preview = (type: string, patch: Record<string, ParamValue>) =>
		write((current) => {
			if (current.some((effect) => effect.type === type)) {
				let isDone = false;
				return current.map((effect) => {
					if (effect.type !== type || isDone) return effect;
					isDone = true;
					return { ...effect, enabled: true, params: { ...effect.params, ...patch } };
				});
			}
			const id = pendingIds.current.get(type) ?? generateUUID();
			pendingIds.current.set(type, id);
			return insertInOrder(current, { id, type, enabled: true, params: { ...defaults(type), ...patch } });
		});

	const commit = () => {
		pendingIds.current.clear();
		editor.timeline.commitPreview();
	};

	const steps = (): GradeStep[] =>
		effects.filter((effect) => GRADE_ORDER.includes(effect.type) && effect.enabled).map(({ type, params }) => ({ type, params }));

	return {
		target,
		count: targets.length,
		get,
		preview,
		commit,
		/** Set and save in one go, for buttons and switches. */
		set: (type: string, patch: Record<string, ParamValue>) => {
			preview(type, patch);
			commit();
		},
		steps,
		/** Replaces the clip's grade; its other effects stay. */
		apply: (next: GradeStep[]) => {
			write((current) =>
				next.reduce<Effect[]>(
					(list, step) =>
						insertInOrder(list, {
							id: generateUUID(),
							type: step.type,
							enabled: true,
							params: { ...defaults(step.type), ...step.params },
						}),
					current.filter((effect) => !GRADE_ORDER.includes(effect.type)),
				),
			);
			commit();
		},
		isBypassed: effects.some((effect) => GRADE_ORDER.includes(effect.type)) &&
			effects.every((effect) => !GRADE_ORDER.includes(effect.type) || !effect.enabled),
		setBypassed: (isBypassed: boolean) => {
			write((current) => current.map((effect) => (GRADE_ORDER.includes(effect.type) ? { ...effect, enabled: !isBypassed } : effect)));
			commit();
		},
	};
}

export type Grade = ReturnType<typeof useGrade>;
