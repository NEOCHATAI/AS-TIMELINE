"use client";

import { useMemo, useRef, useState } from "react";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import { usePreviewViewport } from "@/preview/components/preview-viewport";
import { getFileTimeAtClipTime } from "@/retime";
import type { VideoElement } from "@/timeline";
import type { FractionBox } from "@/tracking/types";
import { TICKS_PER_SECOND } from "@/wasm";
import { canvasSize, followedClip } from "../actions";
import { useFollowStore } from "../follow-store";
import { placeFootage, type Point } from "../place";
import { momentAt, targetPath } from "../target-path";
import { startFollowing } from "../run";

/** Smaller than this is a click, not a box. */
const LEAST_PIXELS = 6;

/** In the preview: draw a box around something, then see it being followed. */
export function TargetOverlay({ trackId, clip }: { trackId: string; clip: VideoElement }) {
	const isDrawing = useFollowStore(({ drawingOn }) => drawingOn === clip.id);
	return (
		<div className="pointer-events-none absolute inset-0 overflow-hidden">
			<FollowedBox clip={clip} />
			{isDrawing && <BoxDrawing trackId={trackId} clip={clip} />}
		</div>
	);
}

function BoxDrawing({ trackId, clip }: { trackId: string; clip: VideoElement }) {
	const editor = useEditor();
	const viewport = usePreviewViewport();
	const canvas = canvasSize(editor);
	const start = useRef<Point | null>(null);
	const [corners, setCorners] = useState<[Point, Point] | null>(null);

	const at = (event: React.PointerEvent): Point | null => {
		const point = viewport.screenToCanvas({ clientX: event.clientX, clientY: event.clientY });
		return point && { x: point.x - canvas.width / 2, y: point.y - canvas.height / 2 };
	};
	const toOverlay = ({ x, y }: Point) => viewport.positionToOverlay({ positionX: x, positionY: y });

	const onPointerDown = (event: React.PointerEvent) => {
		if (event.button !== 0) return;
		event.stopPropagation();
		event.currentTarget.setPointerCapture(event.pointerId);
		editor.playback.pause();
		start.current = at(event);
	};
	const onPointerMove = (event: React.PointerEvent) => {
		const point = at(event);
		if (start.current && point) setCorners([start.current, point]);
	};
	const onPointerUp = () => {
		start.current = null;
		if (!corners) return;
		const [a, b] = corners.map(toOverlay);
		setCorners(null);
		if (Math.abs(a.x - b.x) < LEAST_PIXELS || Math.abs(a.y - b.y) < LEAST_PIXELS) return;
		const localTime = editor.playback.getCurrentTime() - clip.startTime;
		void startFollowing({ editor, trackId, clip, localTime, box: boxOnFootage({ clip, corners, localTime, editor }) });
	};

	const [from, to] = (corners ?? []).map(toOverlay);
	return (
		<div
			className="pointer-events-auto absolute inset-0 cursor-crosshair touch-none"
			data-testid="draw-target"
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={() => {
				start.current = null;
				setCorners(null);
			}}
		>
			{from && to && (
				<div
					className="border-primary bg-primary/15 absolute rounded-sm border-2"
					style={{
						left: Math.min(from.x, to.x),
						top: Math.min(from.y, to.y),
						width: Math.abs(to.x - from.x),
						height: Math.abs(to.y - from.y),
					}}
				/>
			)}
		</div>
	);
}

function boxOnFootage({
	clip,
	corners,
	localTime,
	editor,
}: {
	clip: VideoElement;
	corners: [Point, Point];
	localTime: number;
	editor: EditorCore;
}): FractionBox {
	const { picture, canvas, carriedBy } = followedClip({ editor, clip, target: { mediaId: clip.mediaId, box: { x: 0, y: 0, width: 1, height: 1 }, track: { samples: [] } } });
	const fileSeconds = getFileTimeAtClipTime({ footage: clip, clipTime: localTime }) / TICKS_PER_SECOND;
	const { toFootage } = placeFootage({ clip, picture, canvas, localTime, fileSeconds, by: carriedBy?.(clip.startTime + localTime) });
	const [a, b] = corners;
	// All four, as the clip may be turned.
	const spots = [a, b, { x: a.x, y: b.y }, { x: b.x, y: a.y }].map(toFootage);
	const range = (read: (point: Point) => number) => {
		const values = spots.map(read).map((value) => Math.min(1, Math.max(0, value)));
		return [Math.min(...values), Math.max(...values)];
	};
	const [left, right] = range(({ x }) => x);
	const [top, bottom] = range(({ y }) => y);
	return { x: left, y: top, width: right - left, height: bottom - top };
}

function FollowedBox({ clip }: { clip: VideoElement }) {
	const editor = useEditor();
	const viewport = usePreviewViewport();
	const target = useFollowStore(({ targets }) => targets[clip.id]);
	const time = useEditor((e) => e.playback.getCurrentTime());
	const followed = useMemo(() => {
		if (!target || target.mediaId !== clip.mediaId) return null;
		const place = followedClip({ editor, clip, target });
		return { picture: place.picture, path: targetPath(place) };
	}, [editor, clip, target]);
	const moment = followed && momentAt({ path: followed.path, time });
	if (!target || !moment || time < clip.startTime || time > clip.startTime + clip.duration) return null;

	const { x, y } = viewport.positionToOverlay({ positionX: moment.at.x, positionY: moment.at.y });
	const size = moment.scale * moment.zoom * viewport.getDisplayScale().x;
	const width = target.box.width * followed.picture.width * size;
	const height = target.box.height * followed.picture.height * size;
	return (
		<div
			data-testid="followed-box"
			className="absolute rounded-md border-2 border-white/90 shadow-[0_0_0_1px_rgb(0_0_0/0.5)]"
			style={{ left: x - width / 2, top: y - height / 2, width, height, transform: `rotate(${moment.rotation}deg)` }}
		/>
	);
}
