"use client";

import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { cn } from "@/utils/ui";

const FINE_DRAG = 0.2;

interface ControlScale {
	min: number;
	max: number;
	defaultValue: number;
	toPosition: (value: number) => number;
	fromPosition: (position: number) => number;
	format: (value: number) => string;
	/** Arrow keys move by this; Shift moves by `bigStep`. */
	step: number;
	bigStep: number;
}

/** Shared behaviour of the fader and the pan control: drag, keys, double-click to reset. */
function useMixerControl({
	value,
	scale,
	isVertical,
	onPreview,
	onCommit,
}: {
	value: number;
	scale: ControlScale;
	isVertical: boolean;
	onPreview: (value: number) => void;
	onCommit: (value: number) => void;
}) {
	const [draft, setDraft] = useState<number | null>(null);
	const latest = useRef(value);
	const drag = useRef<{ at: number; position: number } | null>(null);
	const shown = draft ?? value;

	const preview = (next: number) => {
		const clamped = Math.min(scale.max, Math.max(scale.min, next));
		// Settles on the default when close to it, like a notch.
		const isNearDefault =
			Math.abs(scale.toPosition(clamped) - scale.toPosition(scale.defaultValue)) < 0.012;
		latest.current = drag.current && isNearDefault ? scale.defaultValue : clamped;
		setDraft(latest.current);
		onPreview(latest.current);
	};
	const commit = () => {
		if (draft === null) return;
		setDraft(null);
		if (latest.current !== value) onCommit(latest.current);
	};

	return {
		shown,
		handlers: {
			role: "slider",
			tabIndex: 0,
			"aria-orientation": isVertical ? ("vertical" as const) : ("horizontal" as const),
			"aria-valuemin": scale.min,
			"aria-valuemax": scale.max,
			"aria-valuenow": Math.round(shown * 10) / 10,
			"aria-valuetext": scale.format(shown),
			onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
				if (event.button !== 0) return;
				event.currentTarget.setPointerCapture(event.pointerId);
				event.currentTarget.focus();
				drag.current = {
					at: isVertical ? event.clientY : event.clientX,
					position: scale.toPosition(shown),
				};
			},
			onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
				const { current } = drag;
				if (!current) return;
				const box = event.currentTarget.getBoundingClientRect();
				const at = isVertical ? event.clientY : event.clientX;
				const length = isVertical ? -box.height : box.width;
				const speed = event.shiftKey ? FINE_DRAG : 1;
				if (at === current.at) return;
				current.position += ((at - current.at) / length) * speed;
				current.at = at;
				preview(scale.fromPosition(current.position));
			},
			onPointerUp: () => {
				drag.current = null;
				commit();
			},
			onPointerCancel: () => {
				drag.current = null;
				commit();
			},
			onDoubleClick: () => {
				setDraft(null);
				if (value !== scale.defaultValue) onCommit(scale.defaultValue);
			},
			onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
				const step = event.shiftKey ? scale.bigStep : scale.step;
				const moves: Record<string, number | undefined> = {
					ArrowUp: shown + step,
					ArrowRight: shown + step,
					ArrowDown: shown - step,
					ArrowLeft: shown - step,
					PageUp: shown + scale.bigStep,
					PageDown: shown - scale.bigStep,
					Home: scale.defaultValue,
				};
				const next = moves[event.key];
				if (next === undefined) return;
				event.preventDefault();
				event.stopPropagation();
				preview(Math.round(next * 10) / 10);
			},
			// Holding a key is one change, so it is one undo step.
			onKeyUp: commit,
			onBlur: commit,
		},
	};
}

interface ControlProps {
	label: string;
	value: number;
	scale: ControlScale;
	onPreview: (value: number) => void;
	onCommit: (value: number) => void;
	className?: string;
}

export function Fader({ label, className, ...props }: ControlProps) {
	const { shown, handlers } = useMixerControl({ ...props, isVertical: true });
	const { toPosition, defaultValue, format } = props.scale;
	return (
		<div
			{...handlers}
			aria-label={label}
			title={`${label}: ${format(shown)} dB. Double-click for ${format(defaultValue)}.`}
			className={cn(
				"group relative w-7 cursor-ns-resize touch-none rounded-lg outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
				className,
			)}
		>
			<span className="bg-muted absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 rounded-full" />
			<span
				className="bg-foreground/40 absolute left-1/2 h-px w-3 -translate-x-1/2"
				style={{ bottom: `${toPosition(defaultValue) * 100}%` }}
			/>
			<span
				className="bg-primary/70 absolute bottom-0 left-1/2 w-1 -translate-x-1/2 rounded-full"
				style={{ height: `${toPosition(shown) * 100}%` }}
			/>
			<span
				className="bg-background border-border absolute left-1/2 flex h-3.5 w-6 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-[5px] border shadow-sm group-hover:brightness-110"
				style={{ bottom: `${toPosition(shown) * 100}%` }}
			>
				<span className="bg-primary h-0.5 w-3 rounded-full" />
			</span>
		</div>
	);
}

export function PanControl({ label, className, ...props }: ControlProps) {
	const { shown, handlers } = useMixerControl({ ...props, isVertical: false });
	const position = props.scale.toPosition(shown) * 100;
	return (
		<div
			{...handlers}
			aria-label={label}
			title={`${label}: ${props.scale.format(shown)}. Double-click for centre.`}
			className={cn(
				"relative h-4 w-full cursor-ew-resize touch-none rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
				className,
			)}
		>
			<span className="bg-muted absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full" />
			<span
				className="bg-primary/70 absolute top-1/2 h-1 -translate-y-1/2 rounded-full"
				style={{ left: `${Math.min(50, position)}%`, width: `${Math.abs(position - 50)}%` }}
			/>
			<span
				className="bg-background border-border absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border shadow-sm"
				style={{ left: `${position}%` }}
			/>
		</div>
	);
}

export type { ControlScale };
