"use client";

import { MagicWand05Icon, PlayCircle02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { type ReactNode, useMemo } from "react";
import { usePropertiesStore } from "@/components/editor/panels/properties/stores/properties-store";
import { useEditor } from "@/editor/use-editor";
import { buildGraphicPreviewUrl } from "@/graphics";
import { LOTTIE_GRAPHIC_ID } from "@/graphics/definitions/lottie";
import type { MediaAsset } from "@/media/types";
import { buildWaveformSourceKey } from "@/media/waveform-summary";
import { footageLength } from "@/retime";
import { NestedClip, NestedIcon } from "@/nested/components/nested-clip";
import { resolveStickerId } from "@/stickers";
import type {
	AudioElement,
	ImageElement,
	TimelineElement,
	TimelineTrack,
	VideoElement,
} from "@/timeline";
import { hasElementEffects } from "@/timeline";
import { buildWaveformGainSamples } from "@/timeline/audio-state";
import { cn } from "@/utils/ui";
import { TICKS_PER_SECOND } from "@/wasm";
import { AudioVolumeLine } from "./audio-volume-line";
import { AudioWaveform, WAVEFORM_GAIN_SAMPLE_COUNT } from "./audio-waveform";
import { Filmstrip } from "./filmstrip";
import { TIMELINE_TRACK_THEME } from "./theme";
import { getTrackHeight } from "./track-layout";

const THUMBNAIL_ASPECT_RATIO = 16 / 9;
/** Very tall or very wide media still gets usable thumbnail slots. */
const THUMBNAIL_ASPECT_LIMITS = { min: 0.5, max: 2.4 };
/** Below this a clip is a sliver: its still thumbnail says as much. */
const FILMSTRIP_MIN_WIDTH_PX = 10;
const LABEL_MIN_WIDTH_PX = 28;

/** Where a clip sits on the timeline, in pixels. Known by maths, never measured. */
export interface ClipPlace {
	left: number;
	width: number;
	pixelsPerSecond: number;
}

interface ClipContentProps {
	element: TimelineElement;
	track: TimelineTrack;
	mediaAsset: MediaAsset | null;
	place: ClipPlace;
}

export function ClipContent({ element, ...props }: ClipContentProps) {
	switch (element.type) {
		case "text":
			return <TextElementContent element={element} />;
		case "effect":
			return <EffectElementContent element={element} />;
		case "sticker":
			return <StickerElementContent element={element} />;
		case "graphic":
			return <GraphicElementContent element={element} />;
		case "audio":
			return <AudioElementContent element={element} {...props} />;
		case "video":
		case "image":
			return <TiledMediaContent element={element} {...props} />;
	}
}

function TextElementContent({
	element,
}: {
	element: Extract<TimelineElement, { type: "text" }>;
}) {
	return (
		<div className="flex size-full items-center justify-start pl-2">
			<span className="truncate text-xs text-white">
				{typeof element.params.content === "string" ? element.params.content : ""}
			</span>
		</div>
	);
}

function EffectElementContent({
	element,
}: {
	element: Extract<TimelineElement, { type: "effect" }>;
}) {
	return (
		<div className="flex size-full items-center justify-start gap-1 pl-2">
			<HugeiconsIcon
				icon={MagicWand05Icon}
				className="size-4 shrink-0 text-white"
			/>
			<span className="truncate text-xs text-white">{element.name}</span>
		</div>
	);
}

function StickerElementContent({
	element,
}: {
	element: Extract<TimelineElement, { type: "sticker" }>;
}) {
	return (
		<div className="flex size-full items-center gap-2 pl-2">
			<Image
				src={resolveStickerId({
					stickerId: element.stickerId,
					options: { width: 20, height: 20 },
				})}
				alt={element.name}
				className="size-4 shrink-0"
				width={20}
				height={20}
				unoptimized
			/>
			<span className="truncate text-xs text-white">{element.name}</span>
		</div>
	);
}

function GraphicElementContent({
	element,
}: {
	element: Extract<TimelineElement, { type: "graphic" }>;
}) {
	if (element.definitionId === LOTTIE_GRAPHIC_ID) {
		return (
			<div className="flex size-full items-center gap-2 pl-2">
				<HugeiconsIcon icon={PlayCircle02Icon} size={14} className="shrink-0 text-white" />
				<span className="truncate text-xs text-white">{element.name}</span>
			</div>
		);
	}
	return (
		<div className="flex size-full items-center gap-2 pl-2">
			<Image
				src={buildGraphicPreviewUrl({
					definitionId: element.definitionId,
					params: element.params,
					size: 20,
				})}
				alt={element.name}
				className="size-4 shrink-0"
				width={20}
				height={20}
				unoptimized
			/>
			<span className="truncate text-xs text-white">{element.name}</span>
		</div>
	);
}

function AudioElementContent({
	element,
	track,
	mediaAsset,
	place,
}: ClipContentProps & { element: AudioElement }) {
	const audioBuffer =
		element.sourceType === "library" ? element.buffer : undefined;
	const audioUrl =
		element.sourceType === "library" ? element.sourceUrl : mediaAsset?.url;
	const sourceFile =
		element.sourceType === "upload" && !mediaAsset?.nested ? mediaAsset?.file : undefined;
	const sourceKey =
		element.sourceType === "upload"
			? buildWaveformSourceKey({ kind: "media", id: element.mediaId })
			: buildWaveformSourceKey({ kind: "library", id: element.sourceUrl });
	const mediaLabel = mediaAsset?.name ?? element.name;
	const gainSamples = useMemo(
		() =>
			buildWaveformGainSamples({
				element,
				count: WAVEFORM_GAIN_SAMPLE_COUNT,
			}),
		[element],
	);
	if (audioBuffer || audioUrl || sourceFile) {
		return (
			<div className="group/audio relative size-full">
				<MediaElementHeader name={mediaLabel} hasFade={false} />
				<div className="absolute inset-x-0 top-5 bottom-0 overflow-hidden">
					<AudioWaveform
						sourceKey={sourceKey}
						sourceFile={sourceFile}
						audioBuffer={audioBuffer}
						audioUrl={audioUrl}
						gainSamples={gainSamples}
						place={place}
						clipDurationSec={element.duration / TICKS_PER_SECOND}
						retime={element.retime}
						sourceStartSec={element.trimStart / TICKS_PER_SECOND}
						sourceDurationSec={element.retime?.reverse ? footageLength(element) / TICKS_PER_SECOND : undefined}
						color={TIMELINE_TRACK_THEME.audio.waveformColor}
					/>
					<AudioVolumeLine element={element} trackId={track.id} />
				</div>
			</div>
		);
	}

	return (
		<div className="group/audio relative size-full">
			<div className="flex size-full items-center pl-2">
				<span className="text-foreground/80 truncate text-xs">
					{element.name}
				</span>
			</div>
			<AudioVolumeLine element={element} trackId={track.id} />
		</div>
	);
}

function EffectsButton({
	element,
	track,
}: {
	element: VideoElement | ImageElement;
	track: TimelineTrack;
}) {
	const editor = useEditor();
	const setActiveTab = usePropertiesStore((s) => s.setActiveTab);

	const handleClick = (event: React.MouseEvent) => {
		event.stopPropagation();
		editor.selection.setSelectedElements({
			elements: [{ trackId: track.id, elementId: element.id }],
		});
		setActiveTab({ elementType: element.type, tabId: "effects" });
	};

	return (
		<button
			type="button"
			className="flex shrink-0 justify-center text-white cursor-pointer"
			onMouseDown={(event) => event.stopPropagation()}
			onClick={handleClick}
		>
			<HugeiconsIcon icon={MagicWand05Icon} size={12} />
		</button>
	);
}

function TiledMediaContent({
	element,
	track,
	mediaAsset,
	place,
}: ClipContentProps & { element: VideoElement | ImageElement }) {
	const { nested } = mediaAsset ?? {};
	if (nested && element.type === "video") {
		return (
			<>
				<NestedClip element={element} nested={nested} place={place} height={getTrackHeight({ type: track.type })} />
				<MediaElementHeader
					name={place.width >= LABEL_MIN_WIDTH_PX ? mediaAsset?.name : null}
					leading={<NestedIcon isMulticam={nested.isMulticam} />}
					hasFade={true}
				/>
			</>
		);
	}

	const imageUrl =
		element.type === "video"
			? mediaAsset?.thumbnailUrl
			: (mediaAsset?.thumbnailUrl ?? mediaAsset?.url);

	if (!imageUrl) {
		return (
			<span className="text-foreground/80 truncate text-xs">
				{element.name}
			</span>
		);
	}

	const trackHeight = getTrackHeight({ type: track.type });
	// Slots keep the picture's own shape, so vertical video isn't stretched.
	const aspect =
		mediaAsset?.width && mediaAsset.height
			? mediaAsset.width / mediaAsset.height
			: THUMBNAIL_ASPECT_RATIO;
	const tileWidth =
		trackHeight *
		Math.min(THUMBNAIL_ASPECT_LIMITS.max, Math.max(THUMBNAIL_ASPECT_LIMITS.min, aspect));

	return (
		<>
			<div
				className="absolute inset-0"
				style={{
					backgroundColor: "var(--muted)",
					backgroundImage: `url(${imageUrl})`,
					backgroundRepeat: "repeat-x",
					backgroundSize: `${tileWidth}px ${trackHeight}px`,
					backgroundPosition: "left center",
					pointerEvents: "none",
				}}
			/>
			{element.type === "video" && mediaAsset?.file && place.width >= FILMSTRIP_MIN_WIDTH_PX && (
				<Filmstrip
					mediaId={mediaAsset.id}
					file={mediaAsset.file}
					tileWidth={tileWidth}
					height={trackHeight}
					place={place}
					sourceStartSec={element.trimStart / TICKS_PER_SECOND}
					sourceDurationSec={
						element.retime?.reverse
							? footageLength(element) / TICKS_PER_SECOND
							: (mediaAsset.duration ?? Number.MAX_SAFE_INTEGER)
					}
					retime={element.retime}
				/>
			)}
			<MediaElementHeader
				name={place.width >= LABEL_MIN_WIDTH_PX ? mediaAsset?.name : null}
				leading={
					hasElementEffects({ element }) ? (
						<EffectsButton element={element} track={track} />
					) : null
				}
				hasFade={true}
			/>
		</>
	);
}

function MediaElementHeader({
	name,
	leading,
	hasFade,
}: {
	name?: string | null;
	leading?: ReactNode;
	hasFade?: boolean;
}) {
	if (!name && !leading) {
		return null;
	}

	return (
		<div
			className={cn(
				"absolute top-0 left-0 flex h-5 w-full pt-1",
				hasFade && "pl-1",
			)}
		>
			{leading && <div className="pl-1">{leading}</div>}
			{name && (
				<span
					className={cn(
						"truncate px-1.5 text-[0.62rem] leading-4 text-white/85",
						// Over pictures the name needs its own ground to stay readable.
						hasFade && "h-4 rounded-full bg-black/55 font-medium text-white",
					)}
				>
					{name}
				</span>
			)}
		</div>
	);
}
