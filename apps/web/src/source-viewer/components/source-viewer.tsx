import {
	ArrowLeft01Icon,
	ArrowRight01Icon,
	Cancel01Icon,
	DragDropIcon,
	MusicNote03Icon,
	PauseIcon,
	PlayIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { formatTimecode } from "opencut-wasm";
import { type DragEvent, type ReactNode, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import { floatToFrameRate, frameRateToFloat } from "@/fps/utils";
import type { MediaAsset } from "@/media/types";
import { attempt } from "@/playback/attempt";
import { speedLabel } from "@/playback/shuttle";
import { type Marks, markedRange, withIn, withOut } from "@/range/marks";
import { NO_MARKS } from "@/range/read";
import { toElementDurationTicks } from "@/timeline/creation";
import { type MediaTime, subMediaTime } from "@/wasm";
import { closeSourceViewer, dropSource, type PlaceMode, placeSource } from "../actions";
import { timeOfFrame } from "../frames";
import type { ViewerCommand } from "../keys";
import { useSourceViewer } from "../store";
import { usePlayer } from "../use-player";
import { useViewerKeys } from "../use-viewer-keys";
import { ScrubBar } from "./scrub-bar";

/** Shows one file from the media library over the preview, to pick the part to use. */
export function SourceViewer() {
	const assetId = useSourceViewer((state) => state.assetId);
	const asset = useEditor((e) => (assetId === null ? undefined : e.media.getAssets().find(({ id }) => id === assetId)));
	const isEditPlaying = useEditor((e) => e.playback.getIsPlaying());

	// Playing the edit, from wherever, means people want to see it.
	useEffect(() => {
		if (isEditPlaying) closeSourceViewer();
	}, [isEditPlaying]);

	return asset ? <Viewer key={asset.id} asset={asset} /> : null;
}

export function Viewer({ asset }: { asset: MediaAsset }) {
	const editor = useEditor();
	const projectFps = useEditor((e) => e.project.getActive().settings.fps);
	const marks = useSourceViewer((state) => state.marks[asset.id]) ?? NO_MARKS;
	const setMarks = useSourceViewer((state) => state.setMarks);
	const fps = asset.type === "video" && asset.fps ? asset.fps : frameRateToFloat(projectFps);
	const player = usePlayer({ seconds: asset.duration ?? 0, fps });
	const { frame, lastFrame, isPlaying } = player;
	const isStill = asset.type === "image";

	const total = toElementDurationTicks({ seconds: asset.duration });
	const here = timeOfFrame({ frame, fps });
	const part = isStill ? null : markedRange({ marks, duration: total });
	const source = { assetId: asset.id, from: part?.start, to: part?.end };
	const timecode = (time: MediaTime) => formatTimecode({ time, format: "HH:MM:SS:FF", rate: floatToFrameRate(fps) }) ?? "";

	const mark = (change: (args: { marks: Marks; time: MediaTime }) => Marks, time: MediaTime) =>
		setMarks({ assetId: asset.id, marks: change({ marks, time }) });
	const place = (mode: PlaceMode) =>
		attempt(() => {
			player.pause();
			placeSource({ editor, ...source, mode });
		});

	const step = (frames: number) => {
		player.pause();
		player.seek(frame + frames);
	};

	const commands: Record<ViewerCommand, () => void> = {
		toggle: player.toggle,
		faster: player.faster,
		pause: player.pause,
		secondBack: () => player.seek(frame - Math.round(fps)),
		secondForward: () => player.seek(frame + Math.round(fps)),
		frameBack: () => step(-1),
		frameForward: () => step(1),
		start: () => player.seek(0),
		end: () => player.seek(lastFrame),
		markIn: () => mark(withIn, here),
		// On the last frame people mean to keep it.
		markOut: () => (frame > 0 || lastFrame === 0) && mark(withOut, frame >= lastFrame ? total : here),
		clearMarks: () => setMarks({ assetId: asset.id, marks: NO_MARKS }),
		insert: () => place("insert"),
		overwrite: () => place("overwrite"),
		close: closeSourceViewer,
	};
	useViewerKeys((command) => commands[command]());

	const startDrag = (event: DragEvent) => {
		const { id, name, type } = asset;
		editor.timeline.dragSource.begin({
			dataTransfer: event.dataTransfer,
			dragData: {
				// Not the id of the file itself: the timeline would add the whole file then.
				id: `part-of-${id}`,
				type: "media",
				mediaType: type,
				name,
				onDrop: (at) => attempt(() => dropSource({ editor, ...source, place: at })),
			},
		});
	};

	return (
		<section
			aria-label={`Viewing ${asset.name}`}
			className="bg-background absolute inset-0 z-40 flex flex-col overflow-hidden rounded-[inherit]"
			data-testid="source-viewer"
		>
			<header className="flex items-center gap-2 px-3.5 pt-2">
				<span className="text-muted-foreground shrink-0 text-xs">From your media</span>
				<h2 className="min-w-0 flex-1 truncate text-sm font-medium" title={asset.name}>
					{asset.name}
				</h2>
				<IconButton icon={Cancel01Icon} label="Back to the edit (Esc)" onClick={closeSourceViewer} />
			</header>

			<div className="flex min-h-0 flex-1 p-2">
				<div className="preview-stage relative flex size-full min-h-0 items-center justify-center overflow-hidden">
					<Stage asset={asset} player={player} />
				</div>
			</div>

			{!isStill && (
				<div className="flex flex-col gap-1 px-3.5">
					<ScrubBar
						frame={frame}
						lastFrame={lastFrame}
						fps={fps}
						total={total}
						marks={marks}
						valueText={timecode(here)}
						onSeek={player.seek}
					/>
					<div className="grid grid-cols-[1fr_auto_1fr] items-center">
						<span className="tabular text-xs">
							{timecode(here)}
							{isPlaying && player.speed > 1 && <b className="ml-2 font-semibold">{speedLabel(player.speed)}</b>}
						</span>
						<div className="flex items-center gap-1">
							<Button variant="ghost" size="sm" onClick={commands.markIn} title="Use it from here (I)">
								Start
							</Button>
							<IconButton icon={ArrowLeft01Icon} label="Back one frame" onClick={commands.frameBack} />
							<IconButton
								icon={isPlaying ? PauseIcon : PlayIcon}
								label={isPlaying ? "Pause" : "Play"}
								onClick={commands.toggle}
							/>
							<IconButton icon={ArrowRight01Icon} label="Forward one frame" onClick={commands.frameForward} />
							<Button variant="ghost" size="sm" onClick={commands.markOut} title="Use it up to here (O)">
								End
							</Button>
						</div>
						<span className="tabular text-muted-foreground justify-self-end text-xs">
							{part ? `${timecode(subMediaTime({ a: part.end, b: part.start }))} marked` : timecode(total)}
						</span>
					</div>
				</div>
			)}

			<footer className="flex flex-wrap items-center justify-center gap-1.5 px-3.5 pt-1.5 pb-3">
				<PlaceButton title="Add it at the playhead and move later clips along (,)" onClick={commands.insert}>
					Insert
				</PlaceButton>
				<PlaceButton title="Add it at the playhead over what is there (.)" onClick={commands.overwrite}>
					Overwrite
				</PlaceButton>
				<PlaceButton title="Add it after the last clip" onClick={() => place("append")}>
					Add to end
				</PlaceButton>
				<div
					draggable
					onDragStart={startDrag}
					onDragEnd={() => editor.timeline.dragSource.end()}
					className="text-muted-foreground hover:bg-accent flex h-7 cursor-grab items-center gap-1.5 rounded-full px-3 text-xs"
					title="Drag this to a place on the timeline"
				>
					<HugeiconsIcon icon={DragDropIcon} className="size-3.5" />
					Drag to timeline
				</div>
			</footer>
		</section>
	);
}

function Stage({ asset, player }: { asset: MediaAsset; player: ReturnType<typeof usePlayer> }) {
	const { ref, events, hasFailed, toggle } = player;
	if (hasFailed || !asset.url) {
		return (
			<p className="text-muted-foreground max-w-64 text-center text-xs leading-relaxed">
				This file can't be shown here. You can still add it to the timeline.
			</p>
		);
	}
	if (asset.type === "image") {
		// eslint-disable-next-line @next/next/no-img-element
		return <img src={asset.url} alt={asset.name} className="max-h-full max-w-full object-contain" />;
	}
	return (
		<>
			{asset.type === "audio" && (
				<HugeiconsIcon icon={MusicNote03Icon} className="text-muted-foreground absolute size-12" />
			)}
			{/* biome-ignore lint/a11y/useMediaCaption: it is the person's own raw footage */}
			<video
				ref={ref}
				src={asset.url}
				preload="auto"
				playsInline
				className="size-full object-contain"
				onClick={toggle}
				{...events}
			/>
		</>
	);
}

function IconButton({ icon, label, onClick }: { icon: IconSvgElement; label: string; onClick: () => void }) {
	return (
		<Button variant="ghost" size="icon" onClick={onClick} title={label} aria-label={label}>
			<HugeiconsIcon icon={icon} />
		</Button>
	);
}

function PlaceButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
	return (
		<Button variant="secondary" size="sm" onClick={onClick} title={title}>
			{children}
		</Button>
	);
}
