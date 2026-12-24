"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { create } from "zustand";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Button } from "@/components/ui/button";
import { PropertyParamField } from "@/components/editor/panels/properties/components/property-param-field";
import { Segmented } from "@/components/ui/segmented";
import { Slider } from "@/components/ui/slider";
import { type CatalogEntry, drawTransitionThumbnail, findCatalogEntry, listTransitions, subscribeCatalog } from "@/packs";
import { CatalogGallery, CatalogThumbnail } from "@/packs/components/catalog-gallery";
import type { ParamDefinition, ParamValues } from "@/params";
import { useEditor } from "@/editor/use-editor";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import type { TimelineElement } from "@/timeline";
import { cn } from "@/utils/ui";
import {
	applyTransition,
	canHaveTransition,
	findCuts,
	type TransitionEdge,
	type TransitionTarget,
} from "../apply";
import {
	DEFAULT_TRANSITION_SECONDS,
	MAX_TRANSITION_SECONDS,
	MIN_TRANSITION_SECONDS,
} from "../definitions";
import { PREVIEW_SIZE } from "../preview";

const NO_TRANSITIONS: readonly CatalogEntry[] = [];
const CATEGORIES = ["Dissolve", "Slide", "Zoom", "Wipe", "Shapes", "3D", "Light", "Glitch", "Distort", "Film & Print"];
const EDGES = [
	{ value: "in", label: "Start of clip" },
	{ value: "out", label: "End of clip" },
] as const;

// Outside the component, so the choice survives switching tabs.
const useTransitionSettings = create<{
	edge: TransitionEdge;
	seconds: number;
	setEdge: (edge: TransitionEdge) => void;
	setSeconds: (seconds: number) => void;
}>((set) => ({
	edge: "in",
	seconds: DEFAULT_TRANSITION_SECONDS,
	setEdge: (edge) => set({ edge }),
	setSeconds: (seconds) => set({ seconds }),
}));

/** Selected clips, or else the main-track clip that starts nearest the playhead. */
function useTargets(): TransitionTarget[] {
	const { selectedElements } = useElementSelection();
	const tracks = useEditor((e) => e.scenes.getActiveSceneOrNull()?.tracks);
	const playhead = useEditor((e) => e.playback.getCurrentTime());
	if (!tracks) return [];

	const all = [...tracks.overlay, tracks.main, ...tracks.audio];
	const selected = selectedElements.flatMap(({ trackId, elementId }) => {
		const element = (
			all.find((track) => track.id === trackId)?.elements as
				| TimelineElement[]
				| undefined
		)?.find((candidate) => candidate.id === elementId);
		return element && canHaveTransition(element) ? [{ trackId, element }] : [];
	});
	if (selected.length > 0) return selected;

	const nearest = (tracks.main.elements as TimelineElement[]).toSorted(
		(a, b) =>
			Math.abs(a.startTime - playhead) - Math.abs(b.startTime - playhead),
	)[0];
	return nearest ? [{ trackId: tracks.main.id, element: nearest }] : [];
}

export function TransitionsView() {
	const editor = useEditor();
	const { edge, seconds, setEdge, setSeconds } = useTransitionSettings();
	const targets = useTargets();
	const key = edge === "in" ? "transitionIn" : "transitionOut";
	const transition = targets[0]?.element[key];
	const current = transition?.type ?? null;
	const transitions = useSyncExternalStore(subscribeCatalog, listTransitions, () => NO_TRANSITIONS);
	const settings = (current && findCatalogEntry(current)?.params) || [];

	const choose = useCallback(
		(type: string | null, params?: ParamValues, length = seconds) => {
			if (targets.length === 0) {
				toast.error("Add a clip to the timeline first");
				return;
			}
			applyTransition({ editor, targets, edge, type, seconds: length, params });
		},
		[editor, targets, edge, seconds],
	);

	const applyToAllCuts = () => {
		const track = editor.scenes.getActiveScene().tracks.main;
		const cuts = findCuts(track);
		if (cuts.length === 0 || !current) {
			toast.error(
				current
					? "The main track has no cuts yet"
					: "Pick a transition first, then apply it to every cut",
			);
			return;
		}
		applyTransition({ editor, targets: cuts, edge: "in", type: current, seconds, params: transition?.params });
		toast.success(`Added to ${cuts.length} cut${cuts.length === 1 ? "" : "s"}`);
	};

	return (
		<PanelView
			title="Transitions"
			scrollClassName="pt-0"
			contentClassName="flex flex-col gap-3 pb-3"
		>
			<div className="transition-controls">
			<Segmented label="Where" items={EDGES} value={edge} onChange={setEdge} className="[&_.segmented-item]:flex-1" />

			<div className="flex items-center gap-3 px-1">
				<Slider
					aria-label="Transition length"
					min={MIN_TRANSITION_SECONDS}
					max={MAX_TRANSITION_SECONDS}
					step={0.1}
					value={[seconds]}
					onValueChange={([value]) => setSeconds(value)}
					// Resize the transition already on the clip as the slider settles.
					onValueCommit={([value]) => current && choose(current, transition?.params, value)}
				/>
				<span className="w-9 shrink-0 text-right text-xs tabular-nums">
					{seconds.toFixed(1)}s
				</span>
			</div>

			<p className="text-muted-foreground truncate px-1 text-xs">
				{targets.length === 0
					? "No clip to apply to yet"
					: targets.length === 1
						? `Applies to ${targets[0].element.name}`
						: `Applies to ${targets.length} selected clips`}
			</p>

			<div className="flex gap-2">
				<Button
					variant="outline"
					size="sm"
					className="flex-1"
					disabled={!current}
					onClick={() => choose(null)}
				>
					Remove
				</Button>
				<Button size="sm" className="flex-1" onClick={applyToAllCuts}>
					Apply to all cuts
				</Button>
			</div>
			</div>

			{current && settings.length > 0 && (
				<TransitionSettings
					key={`${targets[0].element.id}:${edge}:${current}`}
					definitions={settings}
					values={transition?.params ?? {}}
					onChange={(params) => choose(current, params)}
				/>
			)}

			<CatalogGallery noun="transition" entries={transitions} categories={CATEGORIES}>
				{(entry) => <TransitionTile entry={entry} isActive={current === entry.type} onChoose={() => choose(entry.type)} />}
			</CatalogGallery>
		</PanelView>
	);
}

/** What can be adjusted about the transition on the clip, like its direction or softness. */
function TransitionSettings({
	definitions,
	values,
	onChange,
}: {
	definitions: readonly ParamDefinition[];
	values: ParamValues;
	onChange: (params: ParamValues) => void;
}) {
	const [draft, setDraft] = useState<ParamValues>(values);
	// A commit can follow a change before the next render.
	const latest = useRef(values);
	return (
		<details className="bg-accent/50 rounded-xl px-3 py-2">
			<summary className="cursor-pointer text-xs font-medium">Adjust this transition</summary>
			<div className="flex flex-col gap-1.5 pt-2">
				{definitions.map((param) => (
					<PropertyParamField
						key={param.key}
						param={param}
						value={draft[param.key] ?? param.default}
						onPreview={(value) => {
							latest.current = { ...latest.current, [param.key]: value };
							setDraft(latest.current);
						}}
						onCommit={() => onChange(latest.current)}
					/>
				))}
			</div>
		</details>
	);
}

function TransitionTile({ entry, isActive, onChoose }: { entry: CatalogEntry; isActive: boolean; onChoose: () => void }) {
	const { type, name } = entry;
	const draw = useCallback(
		({ canvas, seconds }: { canvas: HTMLCanvasElement; seconds?: number }) =>
			// A second of movement, then a short rest on the new picture.
			drawTransitionThumbnail({ canvas, type, progress: seconds === undefined ? undefined : Math.min(1, seconds % 1.4) }),
		[type],
	);
	return (
		<button
			type="button"
			data-tile
			data-testid={`transition-${type}`}
			className="press flex w-full min-w-0 flex-col gap-1 outline-none"
			aria-pressed={isActive}
			title={name}
			onClick={onChoose}
		>
			<span
				className={cn(
					"block aspect-square w-full overflow-hidden rounded-[11px] shadow-[inset_0_0_0_0.5px_var(--border)]",
					isActive && "ring-primary ring-2",
				)}
			>
				<CatalogThumbnail draw={draw} size={PREVIEW_SIZE} label={name} />
			</span>
			<span className={cn("w-full truncate px-0.5 text-left text-[0.7rem]", isActive ? "text-foreground" : "text-muted-foreground")}>{name}</span>
		</button>
	);
}
