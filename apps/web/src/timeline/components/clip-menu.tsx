"use client";

import {
	AlignLeftIcon,
	AlignRightIcon,
	Camera02Icon,
	ClipboardIcon,
	Copy01Icon,
	Delete02Icon,
	Exchange01Icon,
	FastWindIcon,
	FilmRoll01Icon,
	KeyframeIcon,
	Layers01Icon,
	Link01Icon,
	Link02Icon,
	Move01Icon,
	ScissorIcon,
	Scissor01Icon,
	Search01Icon,
	SnowIcon,
	TextIcon,
	Unlink01Icon,
	Unlink02Icon,
	ViewIcon,
	ViewOffSlashIcon,
	VolumeHighIcon,
	VolumeMute02Icon,
	VolumeOffIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps, ReactNode } from "react";
import { invokeAction, type TActionWithOptionalArgs } from "@/actions";
import { useShortcutLabel } from "@/actions/use-shortcut-label";
import { getElementKeyframes } from "@/animation";
import { useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { splitAtScenes } from "@/analysis/split-at-scenes";
import { runTool } from "@/audio-fx/components/run-tool";
import { freezeFrame, linkClips, pasteSettings, unlinkClips } from "@/editing/actions";
import { addController, putVideoInsideText, toggleMotionBlur } from "@/compositing/actions";
import { hasPicture } from "@/compositing/matte";
import { sortForStencil } from "@/compositing/plan-matte";
import { compositingOf } from "@/compositing/types";
import { attempt } from "@/editing/components/attempt";
import { ColorLabelMenu } from "@/editing/components/color-label-menu";
import { openPasteSettings } from "@/editing/components/paste-settings-dialog";
import { openReplaceClip } from "@/editing/components/replace-clip-dialog";
import { isStill } from "@/editing/freeze";
import { findSoundOf, isOneGroup, withLinked } from "@/editing/links";
import { isMediaClip } from "@/editing/replace";
import { useEditor } from "@/editor/use-editor";
import { mediaSupportsAudio } from "@/media/media-utils";
import type { MediaAsset } from "@/media/types";
import { canElementBeHidden, canElementHaveAudio, hasMediaId, type TimelineElement, type TimelineTrack } from "@/timeline";
import { canToggleSourceAudio, getSourceAudioActionLabel } from "@/timeline/audio-separation";
import { isElementMuted } from "@/timeline/audio-state";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import { useTimelineStore } from "@/timeline/timeline-store";

/** What right-clicking a clip offers. Mounted only while the menu is open. */
export function ClipMenuItems({
	element,
	track,
	mediaAsset,
}: {
	element: TimelineElement;
	track: TimelineTrack;
	mediaAsset: MediaAsset | null;
}) {
	const editor = useEditor();
	const { selectedElements } = useElementSelection();
	const requestRevealMedia = useAssetsPanelStore((s) => s.requestRevealMedia);
	const isExpanded = useTimelineStore((s) => s.expandedElementIds.has(element.id));
	const toggleElementExpanded = useTimelineStore((s) => s.toggleElementExpanded);

	const isCurrentElementSelected = selectedElements.some(
		(selected) => selected.elementId === element.id && selected.trackId === track.id,
	);
	const hasAudio = mediaSupportsAudio({ media: mediaAsset });
	const hasKeyframes = getElementKeyframes({ animations: element.animations }).length > 0;
	const isMuted = canElementHaveAudio(element) && isElementMuted({ element });
	const canToggleCurrentSourceAudio =
		selectedElements.length === 1 &&
		!(element.type === "video" && isStill(element.retime)) &&
		isCurrentElementSelected &&
		canToggleSourceAudio(element, mediaAsset);
	const sourceAudioLabel =
		element.type === "video" ? getSourceAudioActionLabel({ element }) : "Extract audio";
	const { tracks } = editor.scenes.getActiveScene();
	const isGroup = isOneGroup({ tracks, refs: selectedElements });
	// Linked clips count as one: the menu is about the one that was clicked.
	const isOneClip = selectedElements.length === 1 || isGroup;
	const isLinked = withLinked({ tracks, refs: [{ trackId: track.id, elementId: element.id }] }).length > 1;
	const hasSoundToLink = !isLinked && selectedElements.length === 1 && findSoundOf({ tracks, element }) !== null;
	const stencil = selectedElements.length > 1 ? sortForStencil({ tracks, clips: selectedElements })?.stencil.element : undefined;
	const hasCopiedClip = editor.clipboard.getEntry()?.type === "elements";
	const handleRevealInMedia = ({ event }: { event: React.MouseEvent }) => {
		event.stopPropagation();
		if (hasMediaId(element)) requestRevealMedia(element.mediaId);
	};

	return (
		<>
		<ActionMenuItem
			action="split"
			icon={<HugeiconsIcon icon={ScissorIcon} />}
		>
			Split
		</ActionMenuItem>
		<ActionMenuItem
			action="split-left"
			icon={<HugeiconsIcon icon={AlignLeftIcon} />}
		>
			Delete left of playhead
		</ActionMenuItem>
		<ActionMenuItem
			action="split-right"
			icon={<HugeiconsIcon icon={AlignRightIcon} />}
		>
			Delete right of playhead
		</ActionMenuItem>
		{element.type === "video" && !isStill(element.retime) && (
			<ToolMenuItem
				icon={<HugeiconsIcon icon={SnowIcon} />}
				run={() => freezeFrame({ editor, clip: { trackId: track.id, elementId: element.id } })}
			>
				Freeze frame at playhead
			</ToolMenuItem>
		)}
		{element.type === "video" && !mediaAsset?.nested && (
			<ContextMenuItem
				icon={<HugeiconsIcon icon={FilmRoll01Icon} />}
				onClick={(event: React.MouseEvent) => {
					event.stopPropagation();
					void runTool({
						working: "Looking for scene changes…",
						run: async (onProgress) => {
							const { cuts } = await splitAtScenes({ editor, trackId: track.id, elementId: element.id, onProgress });
							return cuts === 0 ? "No scene changes in this clip." : `Split at ${cuts} scene ${cuts === 1 ? "change" : "changes"}.`;
						},
					});
				}}
			>
				Split at scene changes
			</ContextMenuItem>
		)}
		<ContextMenuSeparator />
		{mediaAsset?.nested && (
			<>
				<ActionMenuItem action="open-compound" icon={<HugeiconsIcon icon={Layers01Icon} />}>
					Open {mediaAsset.nested.isMulticam ? "multicam" : "compound"} clip
				</ActionMenuItem>
				<ActionMenuItem action="break-compound" icon={<HugeiconsIcon icon={Unlink02Icon} />}>
					Break apart
				</ActionMenuItem>
			</>
		)}
		{element.type !== "audio" && element.type !== "effect" && (
			<ActionMenuItem action="make-compound" icon={<HugeiconsIcon icon={Layers01Icon} />}>
				Make compound clip
			</ActionMenuItem>
		)}
		{element.type === "video" && selectedElements.length > 1 && (
			<ActionMenuItem action="make-multicam" icon={<HugeiconsIcon icon={Camera02Icon} />}>
				Make multicam clip
			</ActionMenuItem>
		)}
		{stencil && (
			<ToolMenuItem icon={<HugeiconsIcon icon={TextIcon} />} run={() => putVideoInsideText({ editor, clips: selectedElements })}>
				{stencil.type === "text" ? "Put inside the text" : "Put inside the shape"}
			</ToolMenuItem>
		)}
		{selectedElements.length > 1 && !isGroup && hasPicture(element) && (
			<ToolMenuItem
				icon={<HugeiconsIcon icon={Move01Icon} />}
				run={() => addController({ editor, clipIds: selectedElements.map(({ elementId }) => elementId) })}
			>
				Move them together
			</ToolMenuItem>
		)}
		{hasPicture(element) && (
			<ToolMenuItem icon={<HugeiconsIcon icon={FastWindIcon} />} run={() => toggleMotionBlur({ editor, clips: selectedElements })}>
				{compositingOf(element).motionBlur ? "Motion blur off" : "Motion blur on"}
			</ToolMenuItem>
		)}
		<ContextMenuSeparator />
		<ActionMenuItem
			action="cut-selected"
			icon={<HugeiconsIcon icon={Scissor01Icon} />}
		>
			Cut
		</ActionMenuItem>
		<CopyMenuItem />
		{hasCopiedClip && (
			<>
				<ToolMenuItem icon={<HugeiconsIcon icon={ClipboardIcon} />} run={() => pasteSettings({ editor })}>
					Paste settings
				</ToolMenuItem>
				<ToolMenuItem icon={<HugeiconsIcon icon={ClipboardIcon} />} run={() => openPasteSettings({ editor })}>
					Choose settings to paste…
				</ToolMenuItem>
			</>
		)}
		{isOneClip && (
			<ActionMenuItem
				action="duplicate-selected"
				icon={<HugeiconsIcon icon={Copy01Icon} />}
			>
				Duplicate
			</ActionMenuItem>
		)}
		{canElementHaveAudio(element) && hasAudio && (
			<MuteMenuItem
				isMultipleSelected={selectedElements.length > 1}
				isCurrentElementSelected={isCurrentElementSelected}
				isMuted={isMuted}
			/>
		)}
		{canToggleCurrentSourceAudio && (
			<ActionMenuItem
				action="toggle-source-audio"
				icon={<HugeiconsIcon icon={Link02Icon} />}
			>
				{sourceAudioLabel}
			</ActionMenuItem>
		)}
		{((selectedElements.length > 1 && !isGroup) || hasSoundToLink) && (
			<ToolMenuItem icon={<HugeiconsIcon icon={Link01Icon} />} run={() => linkClips({ editor })}>
				{hasSoundToLink ? "Link with its sound" : "Link clips"}
			</ToolMenuItem>
		)}
		{isLinked && (
			<ToolMenuItem icon={<HugeiconsIcon icon={Unlink01Icon} />} run={() => unlinkClips({ editor })}>
				Unlink clips
			</ToolMenuItem>
		)}
		<ColorLabelMenu label={element.colorLabel} />
		{canElementBeHidden(element) && (
			<VisibilityMenuItem
				element={element}
				isMultipleSelected={selectedElements.length > 1}
				isCurrentElementSelected={isCurrentElementSelected}
			/>
		)}
		{hasKeyframes && (
			<ContextMenuItem
				icon={<HugeiconsIcon icon={KeyframeIcon} />}
				onClick={(event: React.MouseEvent) => {
					event.stopPropagation();
					toggleElementExpanded(element.id);
				}}
			>
				{isExpanded ? "Collapse keyframes" : "Expand keyframes"}
			</ContextMenuItem>
		)}
		{isOneClip && isMediaClip(element) && (
			<ToolMenuItem
				icon={<HugeiconsIcon icon={Exchange01Icon} />}
				run={() => openReplaceClip({ clip: { trackId: track.id, elementId: element.id } })}
			>
				Replace clip…
			</ToolMenuItem>
		)}
		{isOneClip && hasMediaId(element) && !mediaAsset?.nested && (
			<>
				<ContextMenuItem
					icon={<HugeiconsIcon icon={Search01Icon} />}
					onClick={(event: React.MouseEvent) =>
						handleRevealInMedia({ event })
					}
				>
					Reveal media
				</ContextMenuItem>
			</>
		)}
		<ContextMenuSeparator />
		<ActionMenuItem
			action="ripple-delete-selected"
			icon={<HugeiconsIcon icon={Delete02Icon} />}
		>
			Delete and close the gap
		</ActionMenuItem>
		<DeleteMenuItem
			isMultipleSelected={selectedElements.length > 1}
			isCurrentElementSelected={isCurrentElementSelected}
			elementType={element.type}
			selectedCount={selectedElements.length}
		/>
	</>
	);
}

function CopyMenuItem() {
	return (
		<ActionMenuItem
			action="copy-selected"
			icon={<HugeiconsIcon icon={Copy01Icon} />}
		>
			Copy
		</ActionMenuItem>
	);
}

function MuteMenuItem({
	isMultipleSelected,
	isCurrentElementSelected,
	isMuted,
}: {
	isMultipleSelected: boolean;
	isCurrentElementSelected: boolean;
	isMuted: boolean;
}) {
	const getIcon = () => {
		if (isMultipleSelected && isCurrentElementSelected) {
			return <HugeiconsIcon icon={VolumeMute02Icon} />;
		}
		return isMuted ? (
			<HugeiconsIcon icon={VolumeOffIcon} />
		) : (
			<HugeiconsIcon icon={VolumeHighIcon} />
		);
	};

	return (
		<ActionMenuItem action="toggle-elements-muted-selected" icon={getIcon()}>
			{isMuted ? "Unmute" : "Mute"}
		</ActionMenuItem>
	);
}

function VisibilityMenuItem({
	element,
	isMultipleSelected,
	isCurrentElementSelected,
}: {
	element: TimelineElement;
	isMultipleSelected: boolean;
	isCurrentElementSelected: boolean;
}) {
	const isHidden = canElementBeHidden(element) && element.hidden;

	const getIcon = () => {
		if (isMultipleSelected && isCurrentElementSelected) {
			return <HugeiconsIcon icon={ViewOffSlashIcon} />;
		}
		return isHidden ? (
			<HugeiconsIcon icon={ViewIcon} />
		) : (
			<HugeiconsIcon icon={ViewOffSlashIcon} />
		);
	};

	return (
		<ActionMenuItem
			action="toggle-elements-visibility-selected"
			icon={getIcon()}
		>
			{isHidden ? "Show" : "Hide"}
		</ActionMenuItem>
	);
}

function DeleteMenuItem({
	isMultipleSelected,
	isCurrentElementSelected,
	elementType,
	selectedCount,
}: {
	isMultipleSelected: boolean;
	isCurrentElementSelected: boolean;
	elementType: TimelineElement["type"];
	selectedCount: number;
}) {
	return (
		<ActionMenuItem
			action="delete-selected"
			variant="destructive"
			icon={<HugeiconsIcon icon={Delete02Icon} />}
		>
			{isMultipleSelected && isCurrentElementSelected
				? `Delete ${selectedCount} elements`
				: `Delete ${elementType === "text" ? "text" : "clip"}`}
		</ActionMenuItem>
	);
}

/** For tools that say themselves why they can't run. */
function ToolMenuItem({ run, ...props }: Omit<ComponentProps<typeof ContextMenuItem>, "onClick"> & { run: () => void }) {
	return (
		<ContextMenuItem
			onClick={(event: React.MouseEvent) => {
				event.stopPropagation();
				attempt(run);
			}}
			{...props}
		/>
	);
}

function ActionMenuItem({
	action,
	children,
	...props
}: Omit<ComponentProps<typeof ContextMenuItem>, "onClick" | "textRight"> & {
	action: TActionWithOptionalArgs;
	children: ReactNode;
}) {
	const shortcut = useShortcutLabel(action);
	return (
		<ContextMenuItem
			onClick={(event: React.MouseEvent) => {
				event.stopPropagation();
				invokeAction(action);
			}}
			textRight={shortcut}
			{...props}
		>
			{children}
		</ContextMenuItem>
	);
}
