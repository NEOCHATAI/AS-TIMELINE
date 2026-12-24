"use client";

import { useEffect, useId, useRef, useState } from "react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { effectsRegistry } from "@/effects";
import { buildDefaultParamValues } from "@/params/registry";
import { useEditor } from "@/editor/use-editor";
import { getFileTimeAtClipTime } from "@/retime";
import { filmstripCache } from "@/services/filmstrip-cache/service";
import { fxRenderer } from "@/services/renderer/fx/fx-renderer";
import type { VisualElement } from "@/timeline";
import { cn } from "@/utils/ui";
import { TICKS_PER_SECOND } from "@/wasm";
import { useGradeStore } from "../grade-store";
import { GRADE_PRESETS, type GradeStep } from "../presets";
import { useGrade } from "../use-grade";

const THUMB_HEIGHT = 120;

/** Looks, shown on your own picture. */
export function LooksView() {
	const grade = useGrade();
	const frame = useSourceFrame(grade.target?.element ?? null);
	const { saved, remove } = useGradeStore();
	const groups = [...new Set(GRADE_PRESETS.map((preset) => preset.group))];
	const current = JSON.stringify(grade.steps());

	const tile = ({ id, name, steps, onRemove }: { id: string; name: string; steps: GradeStep[]; onRemove?: () => void }) => {
		const full = steps.map(({ type, params }) => ({
			type,
			params: { ...buildDefaultParamValues(effectsRegistry.get(type).params), ...params },
		}));
		return (
			<LookTile
				key={id}
				name={name}
				steps={full}
				frame={frame}
				isActive={steps.length > 0 && JSON.stringify(full) === current}
				disabled={!grade.target}
				onClick={() => grade.apply(steps)}
				onRemove={onRemove}
			/>
		);
	};

	return (
		<PanelView title="Looks">
			<div className="flex flex-col gap-5">
				{!grade.target && <p className="text-muted-foreground text-xs">Add a clip, then click a look to try it on.</p>}
				{saved.length > 0 && (
					<Group title="Yours">
						{saved.map((item) => tile({ ...item, onRemove: () => remove(item.id) }))}
					</Group>
				)}
				{groups.map((group) => (
					<Group key={group} title={group}>
						{group === "Natural" && tile({ id: "none", name: "Original", steps: [] })}
						{GRADE_PRESETS.filter((preset) => preset.group === group).map(tile)}
					</Group>
				))}
			</div>
		</PanelView>
	);
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<section className="flex flex-col gap-2">
			<h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
			<div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))" }}>
				{children}
			</div>
		</section>
	);
}

function LookTile({
	name,
	steps,
	frame,
	isActive,
	disabled,
	onClick,
	onRemove,
}: {
	name: string;
	steps: GradeStep[];
	frame: HTMLCanvasElement | null;
	isActive: boolean;
	disabled: boolean;
	onClick: () => void;
	onRemove?: () => void;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const key = JSON.stringify(steps);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas || !frame) return;
		const observer = new IntersectionObserver(([entry]) => {
			if (!entry.isIntersecting) return;
			observer.disconnect();
			canvas.width = frame.width;
			canvas.height = frame.height;
			const effects = (JSON.parse(key) as GradeStep[]).map((step) => ({ ...step, time: 0 }));
			const picture = effects.length > 0 ? fxRenderer.apply({ source: frame, width: frame.width, height: frame.height, effects }) : frame;
			canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
		});
		observer.observe(canvas);
		return () => observer.disconnect();
	}, [frame, key]);

	return (
		<div className="group relative">
			<button
				type="button"
				disabled={disabled}
				aria-pressed={isActive}
				className="flex w-full cursor-pointer flex-col gap-1 text-left disabled:cursor-default"
				onClick={onClick}
			>
				<span
					className={cn(
						"bg-accent block aspect-video w-full overflow-hidden rounded-[11px] shadow-[inset_0_0_0_0.5px_var(--border)]",
						isActive && "ring-primary ring-2",
					)}
				>
					<canvas ref={canvasRef} className="size-full object-cover" />
				</span>
				<span className={cn("truncate px-0.5 text-[0.7rem]", isActive ? "text-foreground font-medium" : "text-muted-foreground group-hover:text-foreground")}>
					{name}
				</span>
			</button>
			{onRemove && (
				<button
					type="button"
					aria-label={`Delete ${name}`}
					className="glass absolute top-1 right-1 size-5 cursor-pointer rounded-full text-xs leading-none opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
					onClick={onRemove}
				>
					×
				</button>
			)}
		</div>
	);
}

/** The clip's own picture at the playhead, before any effects. */
function useSourceFrame(element: VisualElement | null) {
	const consumerId = useId();
	const asset = useEditor((e) => (element && "mediaId" in element ? e.media.getAssets().find((item) => item.id === element.mediaId && !item.nested) : undefined));
	// Half-second steps: close enough to choose a look by, and cheap while playing.
	const timeMs = useEditor((e) => {
		if (element?.type !== "video") return 0;
		const local = Math.min(Math.max(0, e.playback.getCurrentTime() - element.startTime), element.duration);
		const source = getFileTimeAtClipTime({ footage: element, clipTime: local });
		return Math.round(source / TICKS_PER_SECOND / 0.5) * 500;
	});
	const [frame, setFrame] = useState<HTMLCanvasElement | null>(null);

	useEffect(() => {
		if (!asset) return;
		let isCurrent = true;
		const show = (picture: CanvasImageSource, width: number, height: number) => {
			if (!isCurrent || !width || !height) return;
			const copy = document.createElement("canvas");
			copy.height = THUMB_HEIGHT;
			copy.width = Math.round((THUMB_HEIGHT * width) / height);
			copy.getContext("2d")?.drawImage(picture, 0, 0, copy.width, copy.height);
			setFrame(copy);
		};
		if (asset.type === "image" && asset.url) {
			const image = new Image();
			image.onload = () => show(image, image.naturalWidth, image.naturalHeight);
			image.src = asset.url;
		} else if (asset.type === "video") {
			const key = { mediaId: asset.id, height: THUMB_HEIGHT, timeMs };
			const ready = () => {
				const bitmap = filmstripCache.get(key);
				if (bitmap) show(bitmap, bitmap.width, bitmap.height);
			};
			ready();
			filmstripCache.want({
				consumerId,
				request: { mediaId: asset.id, file: asset.file, height: THUMB_HEIGHT, timesMs: [timeMs], isBusy: () => false },
				onFrame: ready,
			});
		}
		return () => {
			isCurrent = false;
			filmstripCache.forget({ consumerId });
		};
	}, [asset, timeMs, consumerId]);

	return asset ? frame : null;
}
