"use client";

import { editedClips } from "@/editing/links";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Segmented } from "@/components/ui/segmented";
import { useEditor } from "@/editor/use-editor";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import { usePropertiesStore } from "./stores/properties-store";
import { getPropertiesConfig } from "./registry";
import { EmptyView } from "./empty-view";
import { SelectionTools } from "@/compositing/components/selection-tools";

export function PropertiesPanel() {
	const editor = useEditor();
	useEditor((e) => e.scenes.getActiveSceneOrNull());
	useEditor((e) => e.media.getAssets());
	const selection = useElementSelection().selectedElements;
	const scene = editor.scenes.getActiveSceneOrNull();
	// A picture selected with its linked sound is still one clip to work on.
	const selectedElements = scene ? [...editedClips({ tracks: scene.tracks, selected: selection })] : selection;
	const { activeTabPerType, setActiveTab } = usePropertiesStore();

	if (selectedElements.length === 0) {
		return (
			<div className="panel flex h-full flex-col items-center justify-center overflow-hidden">
				<EmptyView />
			</div>
		);
	}

	if (selectedElements.length > 1) {
		return (
			<div className="panel flex h-full flex-col items-center justify-center gap-3 overflow-hidden">
				<p className="text-muted-foreground text-sm">
					{selectedElements.length} clips selected
				</p>
				<SelectionTools clips={selectedElements} />
			</div>
		);
	}

	const mediaAssets = editor.media.getAssets();

	const elementsWithTracks = editor.timeline.getElementsWithTracks({
		elements: selectedElements,
	});
	const elementWithTrack = elementsWithTracks[0];

	if (!elementWithTrack) return null;

	const { element, track } = elementWithTrack;
	const config = getPropertiesConfig({ element, mediaAssets });
	const visibleTabs = config.tabs;

	const storedTabId = activeTabPerType[element.type];
	const isStoredTabVisible = visibleTabs.some((t) => t.id === storedTabId);
	const activeTabId = isStoredTabVisible ? storedTabId : config.defaultTab;
	const activeTab =
		visibleTabs.find((t) => t.id === activeTabId) ?? visibleTabs[0];

	if (!activeTab) return null;

	return (
		<div className="panel flex h-full flex-col overflow-hidden" data-testid="inspector">
			{visibleTabs.length > 1 && (
				<div className="shrink-0 p-2.5 pb-1.5">
					<Segmented
						label="Clip settings"
						value={activeTab.id}
						onChange={(tabId) => setActiveTab({ elementType: element.type, tabId })}
						items={visibleTabs.map((tab) => ({
							value: tab.id,
							label: tab.label,
							icon: visibleTabs.length > 4 ? tab.icon : undefined,
							iconOnly: visibleTabs.length > 4 && tab.id !== activeTab.id,
						}))}
						className={visibleTabs.length > 4 ? "is-icons" : undefined}
					/>
				</div>
			)}
			<ScrollArea className="min-h-0 flex-1 scrollbar-hidden pb-3">
				{activeTab.content({ trackId: track.id })}
			</ScrollArea>
		</div>
	);
}
