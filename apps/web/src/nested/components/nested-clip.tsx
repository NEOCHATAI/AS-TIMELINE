"use client";

import { Camera02Icon, Layers01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMemo } from "react";
import { useEditor } from "@/editor/use-editor";
import type { NestedTimeline } from "@/media/types";
import { footageLength } from "@/retime";
import type { VideoElement } from "@/timeline";
import type { ClipPlace } from "@/timeline/components/clip-content";
import { Filmstrip } from "@/timeline/components/filmstrip";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";
import { cutToRange } from "../cut";
import { camerasOf } from "../nest";

/** Narrower than this, a piece's pictures say nothing. */
const LEAST_PIECE_PX = 10;

/** A clip with a timeline inside shows that timeline's own footage, cut by cut. */
export function NestedClip({ element, nested, place, height }: { element: VideoElement; nested: NestedTimeline; place: ClipPlace; height: number }) {
	const assets = useEditor((e) => e.media.getAssets());
	const { retime, trimStart, duration, angle } = element;
	const pieces = useMemo(() => {
		// Sped-up parts and backwards clips would need their pictures bent; the colour says enough.
		if (retime?.curve || retime?.reverse) return [];
		const rate = retime?.rate ?? 1;
		const pixelsPerSecond = place.pixelsPerSecond / rate;
		const cameras = camerasOf(nested.tracks);
		const isUsed = ({ elements }: { elements: readonly unknown[] }) => elements.length > 0;
		const shown = (nested.isMulticam && cameras.find(({ id }) => id === angle)) || cameras.find(isUsed);
		const to = mediaTime({ ticks: Math.round(trimStart + duration * rate) });
		return (shown?.elements ?? []).flatMap((inner) => {
			const part = inner.type === "video" ? cutToRange({ element: inner, from: trimStart, to }) : null;
			const asset = part && assets.find(({ id }) => id === part.mediaId);
			if (part?.type !== "video" || !asset || asset.nested) return [];
			const offset = ((part.startTime - trimStart) / TICKS_PER_SECOND) * pixelsPerSecond;
			const width = (part.duration / TICKS_PER_SECOND) * pixelsPerSecond;
			return width < LEAST_PIECE_PX ? [] : [{ part, asset, offset, width, pixelsPerSecond }];
		});
	}, [retime, trimStart, duration, angle, nested, assets, place.pixelsPerSecond]);

	return (
		<div className="pointer-events-none absolute inset-0 bg-[color-mix(in_oklab,var(--primary)_38%,var(--muted))]" data-testid="nested-clip">
			{pieces.map(({ part, asset, offset, width, pixelsPerSecond }) => (
				<div key={part.id} className="absolute inset-y-0 overflow-hidden" style={{ left: offset, width }}>
					<Filmstrip
						mediaId={asset.id}
						file={asset.file}
						tileWidth={height * (asset.width && asset.height ? Math.min(2.4, Math.max(0.5, asset.width / asset.height)) : 16 / 9)}
						height={height}
						place={{ left: place.left + offset, width, pixelsPerSecond }}
						sourceStartSec={part.trimStart / TICKS_PER_SECOND}
						sourceDurationSec={part.retime?.reverse ? footageLength(part) / TICKS_PER_SECOND : (asset.duration ?? Number.MAX_SAFE_INTEGER)}
						retime={part.retime}
					/>
				</div>
			))}
		</div>
	);
}

export function NestedIcon({ isMulticam }: { isMulticam: boolean }) {
	return <HugeiconsIcon icon={isMulticam ? Camera02Icon : Layers01Icon} size={12} className="shrink-0 text-white" />;
}
