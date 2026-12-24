"use client";

import { useCallback, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { AddClipEffectCommand } from "@/commands/timeline/element/effects/add-effect";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { useEditor } from "@/editor/use-editor";
import { EFFECT_TARGET_ELEMENT_TYPES, effectsRegistry } from "@/effects";
import { EFFECT_CATEGORIES } from "@/effects/definitions";
import { type CatalogEntry, drawEffectThumbnail, listEffects, subscribeCatalog } from "@/packs";
import { CatalogGallery, CatalogThumbnail } from "@/packs/components/catalog-gallery";
import { effectPreviewService } from "@/services/renderer/effect-preview";
import type { TimelineElement } from "@/timeline";
import { buildEffectElement } from "@/timeline/element-utils";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";

const isLayerOnly = (type: string) => effectsRegistry.has(type) && effectsRegistry.get(type).layerOnly === true;

const NO_EFFECTS: readonly CatalogEntry[] = [];

function useSelectedClips(): Array<{ trackId: string; element: TimelineElement }> {
	const { selectedElements } = useElementSelection();
	const tracks = useEditor((e) => e.scenes.getActiveSceneOrNull()?.tracks);
	if (!tracks) return [];
	const all = [...tracks.overlay, tracks.main];
	return selectedElements.flatMap(({ trackId, elementId }) => {
		const element = (all.find(({ id }) => id === trackId)?.elements as TimelineElement[] | undefined)?.find(({ id }) => id === elementId);
		return element && element.type !== "effect" && element.type !== "audio" ? [{ trackId, element }] : [];
	});
}

export function EffectsView() {
	const editor = useEditor();
	const effects = useSyncExternalStore(subscribeCatalog, listEffects, () => NO_EFFECTS);
	const targets = useSelectedClips();
	const target = targets.length === 1 ? targets[0].element.name : targets.length > 1 ? `${targets.length} selected clips` : null;

	const addLayer = (entry: CatalogEntry) =>
		editor.timeline.insertElement({
			placement: { mode: "auto", trackType: "effect" },
			element: buildEffectElement({ effectType: entry.type, startTime: editor.playback.getCurrentTime() }),
		});

	const choose = (entry: CatalogEntry) => {
		if (targets.length === 0 || isLayerOnly(entry.type)) {
			addLayer(entry);
			return;
		}
		for (const { trackId, element } of targets) {
			editor.command.execute({ command: new AddClipEffectCommand({ trackId, elementId: element.id, effectType: entry.type }) });
		}
		toast.success(`${entry.name} added to ${target}`);
	};

	return (
		<PanelView title="Effects">
			<p className="text-muted-foreground truncate pb-2.5 text-xs">
				{target ? `Click adds to ${target}` : "Click adds a layer over everything below it"}
			</p>
			<CatalogGallery noun="effect" entries={effects} categories={EFFECT_CATEGORIES}>
				{(entry) => <EffectTile entry={entry} onChoose={() => choose(entry)} onAddLayer={() => addLayer(entry)} />}
			</CatalogGallery>
		</PanelView>
	);
}

function EffectTile({ entry, onChoose, onAddLayer }: { entry: CatalogEntry; onChoose: () => void; onAddLayer: () => void }) {
	const { type, name } = entry;
	const draw = useCallback(
		({ canvas, seconds }: { canvas: HTMLCanvasElement; seconds?: number }) => drawEffectThumbnail({ canvas, type, seconds }),
		[type],
	);
	return (
		<DraggableItem
			name={name}
			preview={
				<button
					type="button"
					data-tile
					data-testid={`effect-${type}`}
					aria-label={`Add ${name}`}
					onClick={onChoose}
					className="size-full outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--primary)]"
				>
					<CatalogThumbnail draw={draw} size={effectPreviewService.PREVIEW_SIZE} label={name} />
				</button>
			}
			dragData={{ id: type, name, type: "effect", effectType: type, targetElementTypes: isLayerOnly(type) ? [] : EFFECT_TARGET_ELEMENT_TYPES }}
			onAddToTimeline={onAddLayer}
			aspectRatio={1}
			isRounded
			variant="card"
			containerClassName="w-full"
		/>
	);
}
