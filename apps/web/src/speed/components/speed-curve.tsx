"use client";

import { useRef, useState } from "react";
import {
	curveClipTime,
	curveRateAt,
	curveSourceTime,
	MAX_CURVE_RATE,
	MAX_SPEED_POINTS,
	MIN_CURVE_RATE,
	type SpeedPoint,
} from "@/retime";

const WIDTH = 280;
const HEIGHT = 132;
const PAD = { left: 30, right: 8, top: 10, bottom: 10 };
const INNER = { width: WIDTH - PAD.left - PAD.right, height: HEIGHT - PAD.top - PAD.bottom };
const GUIDES = [0.1, 0.25, 0.5, 1, 2, 5, 10];
const SAMPLES = 96;
/** Points can't sit closer than this share of the clip. */
const GAP = 0.004;
const GRAB = 0.045;

const toY = (rate: number) =>
	PAD.top + INNER.height * (1 - Math.log(rate / MIN_CURVE_RATE) / Math.log(MAX_CURVE_RATE / MIN_CURVE_RATE));
const toRate = (y: number) =>
	MIN_CURVE_RATE * (MAX_CURVE_RATE / MIN_CURVE_RATE) ** (1 - (y - PAD.top) / INNER.height);
const rateLabel = (rate: number) => `${rate >= 1 ? Number(rate.toFixed(1)) : Number(rate.toFixed(2))}x`;

/** Normal speed is easy to hit, and values stay readable. */
function tidyRate(rate: number): number {
	const clamped = Math.min(MAX_CURVE_RATE, Math.max(MIN_CURVE_RATE, rate));
	return Math.abs(Math.log(clamped)) < 0.06 ? 1 : Number(clamped.toFixed(2));
}

export function curvePath({ points, span, width, height }: { points: readonly SpeedPoint[]; span: number; width: number; height: number }): string {
	return Array.from({ length: SAMPLES + 1 }, (_, index) => {
		const share = index / SAMPLES;
		const rate = curveRateAt({ points, clip: curveClipTime({ points, source: share * span }) });
		const x = PAD.left + share * INNER.width;
		const scaled = [((x - PAD.left) / INNER.width) * width, ((toY(rate) - PAD.top) / INNER.height) * height];
		return `${index === 0 ? "M" : "L"}${scaled[0].toFixed(1)} ${scaled[1].toFixed(1)}`;
	}).join(" ");
}

/**
 * Speed along the clip's footage. Drag a point to change speed or move it, click
 * the line to add one, double-click a point to remove it.
 */
export function SpeedCurve({
	points,
	span,
	playedAt,
	onPreview,
	onCommit,
}: {
	points: readonly SpeedPoint[];
	/** Ticks of footage the clip shows. */
	span: number;
	/** Ticks from the clip's start, when the playhead is on it. */
	playedAt: number | null;
	onPreview: (points: SpeedPoint[]) => void;
	onCommit: (points: SpeedPoint[]) => void;
}) {
	const svgRef = useRef<SVGSVGElement>(null);
	// Pointer events outrun React, so a drag works from its own copy.
	const drag = useRef<{ index: number; points: SpeedPoint[]; hasMoved: boolean } | null>(null);
	const [active, setActive] = useState<number | null>(null);

	const at = (event: React.PointerEvent | React.MouseEvent) => {
		const box = (svgRef.current as SVGSVGElement).getBoundingClientRect();
		const x = ((event.clientX - box.left) / box.width) * WIDTH;
		const y = ((event.clientY - box.top) / box.height) * HEIGHT;
		return { share: Math.min(1, Math.max(0, (x - PAD.left) / INNER.width)), y: Math.min(HEIGHT - PAD.bottom, Math.max(PAD.top, y)) };
	};
	const nearest = ({ share, y }: { share: number; y: number }) => {
		let best = { index: -1, distance: GRAB };
		points.forEach((point, index) => {
			const distance = Math.hypot(point.at / span - share, (toY(point.rate) - y) / WIDTH);
			if (distance < best.distance) best = { index, distance };
		});
		return best.index;
	};

	const onPointerDown = (event: React.PointerEvent) => {
		if (event.button !== 0) return;
		const spot = at(event);
		let index = nearest(spot);
		let next = [...points];
		let hasMoved = false;
		if (index < 0) {
			if (points.length >= MAX_SPEED_POINTS) return;
			const added = { at: Math.round(spot.share * span), rate: tidyRate(toRate(spot.y)) };
			next = [...points, added].sort((a, b) => a.at - b.at);
			index = next.indexOf(added);
			hasMoved = true;
			onPreview(next);
		}
		drag.current = { index, points: next, hasMoved };
		setActive(index);
		event.currentTarget.setPointerCapture(event.pointerId);
	};
	const onPointerMove = (event: React.PointerEvent) => {
		const current = drag.current;
		if (!current) return;
		const { share, y } = at(event);
		const { index } = current;
		const low = index === 0 ? Math.min(0, current.points[0].at / span) : current.points[index - 1].at / span + GAP;
		const isLast = index === current.points.length - 1;
		const high = isLast ? Math.max(1, current.points[index].at / span) : current.points[index + 1].at / span - GAP;
		const next = current.points.map((point, i) =>
			i === index ? { at: Math.round(Math.min(high, Math.max(low, share)) * span), rate: tidyRate(toRate(y)) } : point,
		);
		drag.current = { index, points: next, hasMoved: true };
		onPreview(next);
	};
	const onPointerUp = () => {
		const current = drag.current;
		drag.current = null;
		setActive(null);
		if (current?.hasMoved) onCommit(current.points);
	};
	const onDoubleClick = (event: React.MouseEvent) => {
		const index = nearest(at(event));
		if (index >= 0 && points.length > 2) onCommit(points.filter((_, i) => i !== index));
	};

	const playhead =
		playedAt === null ? null : PAD.left + Math.min(1, Math.max(0, curveSourceTime({ points, clip: playedAt }) / span)) * INNER.width;
	const shown = active === null ? null : points[active];

	return (
		<svg
			ref={svgRef}
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
			className="bg-background/40 w-full touch-none rounded-lg border select-none"
			role="img"
			aria-label="Speed along the clip"
			data-testid="speed-curve"
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
			onDoubleClick={onDoubleClick}
		>
			{GUIDES.map((rate) => (
				<g key={rate} className="text-muted-foreground">
					<line
						x1={PAD.left}
						x2={WIDTH - PAD.right}
						y1={toY(rate)}
						y2={toY(rate)}
						stroke="currentColor"
						strokeOpacity={rate === 1 ? 0.55 : 0.16}
						strokeDasharray={rate === 1 ? undefined : "2 3"}
					/>
					<text x={PAD.left - 5} y={toY(rate) + 3} textAnchor="end" fontSize={8} fill="currentColor">
						{rateLabel(rate)}
					</text>
				</g>
			))}
			{playhead !== null && (
				<line x1={playhead} x2={playhead} y1={PAD.top - 4} y2={HEIGHT - PAD.bottom + 4} className="stroke-foreground/50" />
			)}
			<path
				d={curvePath({ points, span, width: INNER.width, height: INNER.height })}
				transform={`translate(${PAD.left} ${PAD.top})`}
				fill="none"
				strokeWidth={2}
				strokeLinejoin="round"
				className="stroke-primary"
			/>
			{points.map((point, index) =>
				point.at < -span * 0.001 || point.at > span * 1.001 ? null : (
					<circle
						key={`${index}-${points.length}`}
						cx={PAD.left + (point.at / span) * INNER.width}
						cy={toY(point.rate)}
						r={active === index ? 5.5 : 4.2}
						className="fill-background stroke-primary cursor-grab"
						strokeWidth={2}
					/>
				),
			)}
			{shown && (
				<text
					x={Math.min(WIDTH - 24, Math.max(PAD.left + 14, PAD.left + (shown.at / span) * INNER.width))}
					y={toY(shown.rate) > 26 ? toY(shown.rate) - 9 : toY(shown.rate) + 17}
					textAnchor="middle"
					fontSize={10}
					fontWeight={600}
					fill="currentColor"
				>
					{rateLabel(shown.rate)}
				</text>
			)}
		</svg>
	);
}

/** A ramp's shape at button size. */
export function RampIcon({ points }: { points: readonly SpeedPoint[] }) {
	// Shapes are stored as shares; the curve maths wants room between points.
	const scaled = points.map(({ at: share, rate }) => ({ at: share * 1000, rate }));
	return (
		<svg viewBox="-1 -1 42 20" className="h-5 w-10" aria-hidden="true">
			<path d={curvePath({ points: scaled, span: 1000, width: 40, height: 18 })} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
		</svg>
	);
}
