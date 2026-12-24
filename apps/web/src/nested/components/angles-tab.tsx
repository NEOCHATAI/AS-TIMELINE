"use client";

import { useEffect, useRef } from "react";
import { Section, SectionContent, SectionFields, SectionHeader, SectionTitle } from "@/components/section";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import type { NestedTimeline } from "@/media/types";
import { getFileTimeAtClipTime } from "@/retime";
import { videoCache } from "@/services/video-cache/service";
import type { VideoElement, VideoTrack } from "@/timeline";
import { isTypableDOMElement } from "@/utils/browser";
import { cn } from "@/utils/ui";
import { TICKS_PER_SECOND } from "@/wasm";
import { chooseCamera, multicamNow } from "../actions";
import { camerasOf } from "../nest";

const PICTURE = { width: 320, height: 180 };
/** Small pictures are for picking a camera, so a few a second are enough. */
const REDRAW_MS = 120;

/** All cameras at once: click one to change to it. */
export function AnglesTab({ element, trackId, nested }: { element: VideoElement; trackId: string; nested: NestedTimeline }) {
	const editor = useEditor();
	const isPlaying = useEditor((e) => e.playback.getIsPlaying());
	const cameras = camerasOf(nested.tracks);
	const shownId = useEditor((e) => multicamNow({ editor: e, clip: { trackId, elementId: element.id } })?.element.angle) ?? cameras[0].id;
	const choose = (camera: string, isOther: boolean) =>
		chooseCamera({ editor, clip: { trackId, elementId: element.id }, camera, isCut: editor.playback.getIsPlaying() !== isOther });
	const chooseRef = useRef(choose);
	useEffect(() => {
		chooseRef.current = choose;
	});

	const ids = cameras.map(({ id }) => id).join(" ");
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];
			if (!digit || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
			const { activeElement } = document;
			if (activeElement instanceof HTMLElement && isTypableDOMElement({ element: activeElement })) return;
			const camera = ids.split(" ")[Number(digit) - 1];
			if (!camera) return;
			event.preventDefault();
			chooseRef.current(camera, event.shiftKey);
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [ids]);

	return (
		<Section sectionKey={`${element.id}:angles`}>
			<SectionHeader>
				<SectionTitle>Cameras</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<div className="grid grid-cols-2 gap-2">
						{cameras.map((camera, index) => (
							<button
								key={camera.id}
								type="button"
								aria-pressed={camera.id === shownId}
								aria-label={`Show ${camera.name}`}
								className={cn(
									"focus-visible:ring-ring relative overflow-hidden rounded-lg bg-black text-left outline-none transition-shadow focus-visible:ring-2",
									camera.id === shownId && "ring-primary ring-2",
								)}
								onClick={(event) => choose(camera.id, event.shiftKey)}
							>
								<CameraPicture editor={editor} camera={camera} clip={element} trackId={trackId} />
								<span className="absolute bottom-1 left-1 max-w-[calc(100%-0.5rem)] truncate rounded-full bg-black/60 px-2 text-[0.65rem] leading-5 font-medium text-white">
									{index < 9 ? `${index + 1}  ` : ""}
									{camera.name}
								</span>
							</button>
						))}
					</div>
					<p className="text-muted-foreground text-xs">
						{isPlaying
							? "Click a camera, or press its number, to cut to it."
							: "Play and click cameras to cut between them live. While paused, a click changes this whole piece; hold Shift to cut at the playhead instead."}
					</p>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}

function CameraPicture({ editor, camera, clip, trackId }: { editor: EditorCore; camera: VideoTrack; clip: VideoElement; trackId: string }) {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		let isBusy = false;
		let isGone = false;
		let last = Number.NaN;
		const draw = async () => {
			const context = canvasRef.current?.getContext("2d");
			if (!context || isBusy) return;
			const now = multicamNow({ editor, clip: { trackId, elementId: clip.id } });
			if (!now) return;
			const { element } = now;
			const clipTime = Math.min(element.duration - 1, Math.max(0, editor.playback.getRenderTime() - element.startTime));
			const time = getFileTimeAtClipTime({ footage: element, clipTime });
			if (time === last) return;
			isBusy = true;
			try {
				const frame = await frameOf({ editor, camera, time });
				if (isGone) return;
				last = time;
				context.fillStyle = "#000";
				context.fillRect(0, 0, PICTURE.width, PICTURE.height);
				if (!frame) return;
				const scale = Math.min(PICTURE.width / frame.width, PICTURE.height / frame.height);
				const [width, height] = [frame.width * scale, frame.height * scale];
				context.drawImage(frame.canvas, (PICTURE.width - width) / 2, (PICTURE.height - height) / 2, width, height);
			} catch {
				// A frame that can't be read leaves the last one standing.
				last = time;
			} finally {
				isBusy = false;
			}
		};
		void draw();
		const timer = setInterval(() => void draw(), REDRAW_MS);
		return () => {
			isGone = true;
			clearInterval(timer);
		};
	}, [editor, camera, clip.id, trackId]);

	return <canvas ref={canvasRef} width={PICTURE.width} height={PICTURE.height} className="block aspect-video w-full" />;
}

/** What a camera filmed at a time (ticks) of the timeline inside. */
async function frameOf({ editor, camera, time }: { editor: EditorCore; camera: VideoTrack; time: number }): Promise<{ canvas: CanvasImageSource; width: number; height: number } | null> {
	const shot = camera.elements.find((element) => time >= element.startTime && time < element.startTime + element.duration);
	const asset = shot && "mediaId" in shot ? editor.media.getAssets().find(({ id }) => id === shot.mediaId) : undefined;
	if (shot?.type !== "video" || !asset || asset.nested) return null;
	const at = getFileTimeAtClipTime({ footage: shot, clipTime: time - shot.startTime });
	const frame = await videoCache.getFrameAt({
		mediaId: asset.id,
		file: asset.file,
		time: Math.max(0, at / TICKS_PER_SECOND),
		owner: `angle:${camera.id}`,
		isBackwards: shot.retime?.reverse,
		isPreview: true,
	});
	if (!frame) return null;
	const { canvas } = frame;
	return { canvas, width: canvas.width, height: canvas.height };
}
