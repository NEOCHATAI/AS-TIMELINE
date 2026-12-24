"use client";

import { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useEditor } from "@/editor/use-editor";
import { canvasSize } from "@/follow/actions";
import { usePreviewViewport } from "@/preview/components/preview-viewport";
import { type FilmedClip, isFilmed } from "../actions";
import { startPick } from "../run";
import { useGradingWork } from "../work-store";

/** Over the preview while a grey spot is being picked: click it, or press Escape to stop. */
export function WhiteBalanceOverlay() {
	const pickingOn = useGradingWork(({ pickingOn }) => pickingOn);
	const clip = useEditor((e) => {
		const tracks = pickingOn ? e.scenes.getActiveSceneOrNull()?.tracks : null;
		if (!tracks) return null;
		const found = [...tracks.overlay, tracks.main].flatMap<FilmedClip>(({ elements }) => elements.filter(({ id }) => id === pickingOn).filter(isFilmed));
		return found[0] ?? null;
	});
	return clip && <Picking key={clip.id} clip={clip} />;
}

function Picking({ clip }: { clip: FilmedClip }) {
	const editor = useEditor();
	const viewport = usePreviewViewport();
	const setPickingOn = useGradingWork(({ setPickingOn }) => setPickingOn);
	const area = useRef<HTMLDivElement>(null);
	const [isBusy, setIsBusy] = useState(false);

	useEffect(() => {
		area.current?.focus();
		// Before the editor's own shortcuts, where Escape clears the selection.
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			event.preventDefault();
			setPickingOn(null);
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [setPickingOn]);

	const onPointerDown = async (event: React.PointerEvent) => {
		event.stopPropagation();
		if (event.button !== 0 || isBusy) return;
		editor.playback.pause();
		const point = viewport.screenToCanvas({ clientX: event.clientX, clientY: event.clientY });
		if (!point) return;
		const { width, height } = canvasSize(editor);
		setIsBusy(true);
		await startPick({ editor, clip, at: { x: point.x - width / 2, y: point.y - height / 2 } });
		setIsBusy(false);
	};

	return (
		<div
			ref={area}
			tabIndex={-1}
			role="application"
			aria-label="Click something in the picture that should be grey or white"
			data-testid="pick-white-balance"
			className="pointer-events-auto absolute inset-0 flex cursor-crosshair touch-none items-start justify-center pt-3 outline-hidden"
			onPointerDown={onPointerDown}
		>
			<p className="bg-background/90 text-foreground pointer-events-none flex items-center gap-2 rounded-full px-3 py-1.5 text-xs shadow">
				{isBusy && <Spinner className="size-3" />}
				Click something that should be grey or white
			</p>
		</div>
	);
}
