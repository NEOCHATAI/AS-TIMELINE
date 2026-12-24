"use client";

import { AssistantPanel } from "@/assistant/components/assistant-panel";
import { useRouter, useSearchParams } from "next/navigation";
import {
	ResizablePanelGroup,
	ResizablePanel,
	ResizableHandle,
} from "@/components/ui/resizable";
import { AssetsPanel } from "@/components/editor/panels/assets";
import { PropertiesPanel } from "@/components/editor/panels/properties";
import { Timeline } from "@/timeline/components";
import { PreviewPanel } from "@/preview/components";
import { EditorHeader } from "@/components/editor/editor-header";
import { EditorProvider } from "@/components/providers/editor-provider";
import { ExchangeHost } from "@/interchange/components/exchange-host";
import { MigrationDialog } from "@/project/components/migration-dialog";
import { MixerPanel } from "@/audio-fx/components/mixer-panel";
import { useWorkspaceStore } from "@/editor/workspace-store";
import { ColorDeck } from "@/grading/components/color-deck";
import { usePasteMedia } from "@/media/use-paste-media";
import { useImportMediaAction } from "@/media/use-import-media-action";
import { Suspense, useEffect, useMemo, useState } from "react";
import { PROJECTS_HREF } from "@/editor/routes";
import { ZERO_MEDIA_TIME } from "@/wasm";
import { useEditor } from "@/editor/use-editor";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import {
	createPreviewOverlayControl,
	isPreviewOverlayVisible,
	mergePreviewOverlaySources,
} from "@/preview/overlays";
import { ProxyMaker } from "@/proxies/components/proxy-maker";
import { usePreviewStore } from "@/preview/preview-store";
import { getGuidePreviewOverlaySource } from "@/guides";
import {
	bookmarkNotesPreviewOverlay,
	getBookmarkPreviewOverlaySource,
} from "@/timeline/bookmarks/index";

export default function EditorPage() {
	return (
		<Suspense fallback={null}>
			<Editor />
		</Suspense>
	);
}

function Editor() {
	const projectId = useSearchParams().get("project");
	const router = useRouter();

	useEffect(() => {
		if (!projectId) router.replace(PROJECTS_HREF);
	}, [projectId, router]);

	if (!projectId) return null;

	return (
		<EditorProvider projectId={projectId}>
			<div className="editor-shell flex h-screen w-screen flex-col overflow-hidden">
				<DegradedRendererBanner />
				<EditorHeader />
				<div className="flex min-h-0 flex-1">
					<div className="min-w-0 flex-1">
						<EditorLayout />
					</div>
					<AssistantPanel />
				</div>
				<MigrationDialog />
				<ExchangeHost />
			</div>
		</EditorProvider>
	);
}

function DegradedRendererBanner() {
	const isDegraded = useEditor((e) => e.renderer.isDegraded);
	const [dismissed, setDismissed] = useState(false);
	if (!isDegraded || dismissed) return null;

	return (
		<div className="bg-accent border-b h-9 flex items-center justify-center gap-2 text-xs text-muted-foreground">
			<span>GPU acceleration is unavailable, so the preview may be slow.</span>
			<Button
				variant="text"
				size="icon"
				className="p-0 w-auto [&_svg]:size-3.5"
				onClick={() => setDismissed(true)}
				aria-label="Dismiss"
			>
				<HugeiconsIcon icon={Cancel01Icon} />
			</Button>
		</div>
	);
}

function EditorLayout() {
	usePasteMedia();
	useImportMediaAction();
	const workspace = useWorkspaceStore((state) => state.workspace);

	return (
		<>
			<ProxyMaker />
			<WorkspaceLayout
				key={workspace}
				id={workspace}
				rows={{ edit: [50, 0, 50], color: [44, 34, 22], audio: [40, 32, 28] }[workspace] as [number, number, number]}
				deck={{ edit: null, color: <ColorDeck />, audio: <MixerPanel className="panel overflow-hidden" /> }[workspace]}
				hasInspector={workspace !== "color"}
			/>
		</>
	);
}

/** Library, viewer and inspector over the timeline; some workspaces dock their own tools between. */
function WorkspaceLayout({
	id,
	rows,
	deck,
	hasInspector,
}: {
	id: string;
	rows: [number, number, number];
	deck: React.ReactNode;
	hasInspector: boolean;
}) {
	return (
		<ResizablePanelGroup direction="vertical" className="size-full gap-1" autoSaveId={`layout-${id}-rows`}>
			<ResizablePanel id="top" order={1} defaultSize={rows[0]} minSize={25} className="min-h-0">
				<ResizablePanelGroup
					direction="horizontal"
					className="size-full gap-1 px-2.5"
					autoSaveId={`layout-${id}-columns`}
				>
					<ResizablePanel id="library" order={1} defaultSize={25} minSize={16} maxSize={42} className="min-w-0">
						<AssetsPanel />
					</ResizablePanel>
					<ResizableHandle withHandle />
					<ResizablePanel id="viewer" order={2} defaultSize={hasInspector ? 51 : 75} minSize={30} className="min-h-0 min-w-0">
						<PreviewWithOverlays />
					</ResizablePanel>
					{hasInspector && (
						<>
							<ResizableHandle withHandle />
							<ResizablePanel id="inspector" order={3} defaultSize={24} minSize={18} maxSize={42} className="min-w-0">
								<PropertiesPanel />
							</ResizablePanel>
						</>
					)}
				</ResizablePanelGroup>
			</ResizablePanel>
			<ResizableHandle withHandle />
			{deck && (
				<>
					<ResizablePanel id="deck" order={2} defaultSize={rows[1]} minSize={18} maxSize={50} className="min-h-0 px-2.5">
						{deck}
					</ResizablePanel>
					<ResizableHandle withHandle />
				</>
			)}
			<ResizablePanel id="timeline" order={3} defaultSize={rows[2]} minSize={14} maxSize={72} className="min-h-0 px-2.5 pb-2.5">
				<Timeline />
			</ResizablePanel>
		</ResizablePanelGroup>
	);
}

function PreviewWithOverlays() {
	const activeScene = useEditor((editor) =>
		editor.scenes.getActiveSceneOrNull(),
	);
	const activeGuide = usePreviewStore((state) => state.activeGuide);
	const overlays = usePreviewStore((state) => state.overlays);
	const setOverlayVisibility = usePreviewStore(
		(state) => state.setOverlayVisibility,
	);
	const showBookmarkNotes = isPreviewOverlayVisible({
		overlay: bookmarkNotesPreviewOverlay,
		overlays,
	});
	// Only follow the playhead when a bookmark note could actually be shown.
	const currentTime = useEditor((editor) =>
		showBookmarkNotes && editor.scenes.getActiveSceneOrNull()?.bookmarks.length
			? editor.playback.getCurrentTime()
			: ZERO_MEDIA_TIME,
	);

	const overlaySource = useMemo(
		() =>
			mergePreviewOverlaySources({
				sources: [
					getGuidePreviewOverlaySource({
						guideId: activeGuide,
					}),
					activeScene
						? getBookmarkPreviewOverlaySource({
								bookmarks: activeScene.bookmarks,
								time: currentTime,
								isVisible: showBookmarkNotes,
							})
						: {
								definitions: [bookmarkNotesPreviewOverlay],
								instances: [],
							},
				],
			}),
		[activeGuide, activeScene, currentTime, showBookmarkNotes],
	);

	const overlayControls = useMemo(
		() =>
			overlaySource.definitions.map((overlay) =>
				createPreviewOverlayControl({ overlay, overlays }),
			),
		[overlaySource.definitions, overlays],
	);

	return (
		<PreviewPanel
			overlayControls={overlayControls}
			overlayInstances={overlaySource.instances}
			onOverlayVisibilityChange={setOverlayVisibility}
		/>
	);
}
