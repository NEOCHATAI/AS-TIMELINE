"use client";

import { useRef, useState } from "react";
import {
	CURVE_CHANNELS,
	type CurveChannel,
	type CurvePoints,
	type CurveSet,
	cleanPoints,
	evaluateCurve,
	identityPoints,
	MAX_CURVE_POINTS,
	parseCurves,
} from "@/effects/color/curves";
import { cn } from "@/utils/ui";

const SIZE = 220;
const PAD = 8;
const INNER = SIZE - PAD * 2;

const CHANNELS: Record<CurveChannel, { label: string; stroke: string; text: string }> = {
	// The master curve follows the theme's text colour, so it shows on light and dark.
	m: { label: "All", stroke: "currentColor", text: "RGB" },
	r: { label: "Red", stroke: "#ff5a4f", text: "R" },
	g: { label: "Green", stroke: "#45d17a", text: "G" },
	b: { label: "Blue", stroke: "#4f9bff", text: "B" },
};

const toScreen = ([x, y]: [number, number]) => [PAD + x * INNER, PAD + (1 - y) * INNER] as const;

const serialize = (set: CurveSet) =>
	JSON.stringify(set, (_key, value) =>
		typeof value === "number" ? Math.round(value * 10000) / 10000 : value,
	);

/**
 * Tone curves: drag a point to bend the curve, click empty space to add one,
 * double-click a point to remove it.
 */
export function CurveEditor({
	value,
	onPreview,
	onCommit,
	isFitted = false,
}: {
	value: string;
	onPreview: (value: string) => void;
	onCommit: () => void;
	/** Fill the height it is given instead of the width. */
	isFitted?: boolean;
}) {
	const [channel, setChannel] = useState<CurveChannel>("m");
	const dragging = useRef<number | null>(null);
	const svgRef = useRef<SVGSVGElement>(null);
	const set = parseCurves(value);
	// While a point is being dragged the editor works from this copy: pointer events
	// arrive faster than React re-renders, so the props would be a step behind.
	const live = useRef<CurveSet>(set);
	if (dragging.current === null) live.current = set;
	const points = set[channel];
	const livePoints = () => live.current[channel];

	const update = (next: CurvePoints, commit = false) => {
		const updated = { ...live.current, [channel]: cleanPoints(next) };
		live.current = updated;
		onPreview(serialize(updated));
		if (commit) onCommit();
	};

	const toCurve = (event: React.PointerEvent): [number, number] => {
		const rect = (svgRef.current as SVGSVGElement).getBoundingClientRect();
		const scale = SIZE / rect.width;
		const x = ((event.clientX - rect.left) * scale - PAD) / INNER;
		const y = 1 - ((event.clientY - rect.top) * scale - PAD) / INNER;
		return [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
	};

	const nearestPoint = (at: [number, number]) => {
		let best = -1;
		let distance = 0.06;
		livePoints().forEach((point, index) => {
			const d = Math.hypot(point[0] - at[0], point[1] - at[1]);
			if (d < distance) {
				distance = d;
				best = index;
			}
		});
		return best;
	};

	const onPointerDown = (event: React.PointerEvent) => {
		if (event.button !== 0) return;
		const at = toCurve(event);
		let index = nearestPoint(at);
		if (index < 0) {
			const current = livePoints();
			if (current.length >= MAX_CURVE_POINTS) return;
			const next = [...current, at].sort((a, b) => a[0] - b[0]);
			index = next.findIndex((point) => point[0] === at[0] && point[1] === at[1]);
			update(next);
		}
		dragging.current = index;
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
	};

	const onPointerMove = (event: React.PointerEvent) => {
		const index = dragging.current;
		if (index === null) return;
		const [x, y] = toCurve(event);
		const next = livePoints().map((point) => [...point] as [number, number]);
		const left = index > 0 ? next[index - 1][0] + 0.01 : 0;
		const right = index < next.length - 1 ? next[index + 1][0] - 0.01 : 1;
		next[index] = [Math.min(right, Math.max(left, x)), y];
		update(next);
	};

	const onPointerUp = () => {
		if (dragging.current === null) return;
		dragging.current = null;
		onCommit();
	};

	const onDoubleClick = (event: React.MouseEvent) => {
		const rect = (svgRef.current as SVGSVGElement).getBoundingClientRect();
		const scale = SIZE / rect.width;
		const at: [number, number] = [
			Math.min(1, Math.max(0, (((event.clientX - rect.left) * scale) - PAD) / INNER)),
			Math.min(1, Math.max(0, 1 - (((event.clientY - rect.top) * scale) - PAD) / INNER)),
		];
		const index = nearestPoint(at);
		const current = livePoints();
		if (index < 0 || current.length <= 2) return;
		update(current.filter((_, i) => i !== index), true);
	};

	const samples = Array.from({ length: 65 }, (_, i) => {
		const x = i / 64;
		return toScreen([x, Math.min(1, Math.max(0, evaluateCurve(points, x)))]);
	});
	const path = samples.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");

	return (
		<div className={cn("flex flex-col gap-2", isFitted ? "h-full" : "w-full")}>
			<div className="flex items-center gap-1">
				{CURVE_CHANNELS.map((key) => (
					<button
						key={key}
						type="button"
						aria-pressed={channel === key}
						aria-label={`${CHANNELS[key].label} curve`}
						onClick={() => setChannel(key)}
						className={cn(
							"h-7 min-w-9 rounded-md border px-2 text-xs font-medium transition-colors",
							channel === key ? "bg-accent border-foreground/30" : "text-muted-foreground border-transparent hover:bg-accent/60",
						)}
						style={channel === key ? { color: CHANNELS[key].stroke } : undefined}
					>
						{CHANNELS[key].text}
					</button>
				))}
				<button
					type="button"
					className="text-muted-foreground hover:text-foreground ml-auto text-xs"
					onClick={() => update(identityPoints(), true)}
				>
					Reset
				</button>
			</div>
			<svg
				ref={svgRef}
				data-testid="curve-editor"
				viewBox={`0 0 ${SIZE} ${SIZE}`}
				className={cn(
					"bg-background/60 touch-none rounded-xl border",
					isFitted ? "aspect-square min-h-0 flex-1" : "mx-auto w-full max-w-60",
				)}
				// The effect row can be dragged to reorder; this must not start that drag.
				onMouseDown={(event) => event.preventDefault()}
				onDragStart={(event) => event.preventDefault()}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerUp}
				onPointerCancel={onPointerUp}
				onDoubleClick={onDoubleClick}
			>
				{[0.25, 0.5, 0.75].map((t) => (
					<g key={t} stroke="currentColor" strokeOpacity={0.12}>
						<line x1={PAD + t * INNER} y1={PAD} x2={PAD + t * INNER} y2={PAD + INNER} />
						<line x1={PAD} y1={PAD + t * INNER} x2={PAD + INNER} y2={PAD + t * INNER} />
					</g>
				))}
				<line x1={PAD} y1={PAD + INNER} x2={PAD + INNER} y2={PAD} stroke="currentColor" strokeOpacity={0.25} strokeDasharray="3 3" />
				<path d={path} fill="none" stroke={CHANNELS[channel].stroke} strokeWidth={2} strokeLinecap="round" />
				{points.map((point, index) => {
					const [cx, cy] = toScreen(point);
					return (
						<circle
							key={`${index}-${point[0]}`}
							cx={cx}
							cy={cy}
							r={5}
							fill="var(--background)"
							stroke={CHANNELS[channel].stroke}
							strokeWidth={2}
							className="cursor-grab"
						/>
					);
				})}
			</svg>
		</div>
	);
}
