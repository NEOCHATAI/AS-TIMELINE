"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { lateFontCount, subscribeToLateFonts } from "@/text/font-loading";
import { cn } from "@/utils/ui";

export type PaintFrame = (args: { ctx: CanvasRenderingContext2D; width: number; height: number; seconds: number }) => void;

/**
 * A small canvas that shows one moment, and plays while it is pointed at or focused.
 * Nothing is prepared or drawn until it scrolls into view.
 */
export function AnimatedPreview({
	prepare,
	seconds,
	poster,
	className,
	label,
	isPlaying = false,
}: {
	/** Loads what's needed (fonts) and returns the painter. Must be stable between renders. */
	prepare: () => Promise<PaintFrame>;
	/** Length of the loop. */
	seconds: number;
	/** The moment shown at rest. */
	poster: number;
	className?: string;
	label: string;
	isPlaying?: boolean;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [paint, setPaint] = useState<{ frame: PaintFrame } | null>(null);
	const [isNear, setIsNear] = useState(false);
	const [size, setSize] = useState({ width: 0, height: 0 });
	const lateFonts = useSyncExternalStore(subscribeToLateFonts, lateFontCount, () => 0);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const near = new IntersectionObserver(([entry]) => setIsNear(entry.isIntersecting), { rootMargin: "120px" });
		const sized = new ResizeObserver(() => {
			const density = Math.min(2, window.devicePixelRatio || 1);
			setSize({ width: Math.round(canvas.clientWidth * density), height: Math.round(canvas.clientHeight * density) });
		});
		near.observe(canvas);
		sized.observe(canvas);
		return () => {
			near.disconnect();
			sized.disconnect();
		};
	}, []);

	useEffect(() => {
		if (!isNear) return;
		let isCurrent = true;
		prepare().then(
			(frame) => isCurrent && setPaint({ frame }),
			(error: unknown) => console.error(`Preview of ${label} failed:`, error),
		);
		return () => {
			isCurrent = false;
		};
	}, [isNear, prepare, label, lateFonts]);

	useEffect(() => {
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext("2d");
		if (!canvas || !ctx || !paint || !isNear || size.width === 0 || size.height === 0) return;
		canvas.width = size.width;
		canvas.height = size.height;
		const draw = (at: number) => {
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, size.width, size.height);
			paint.frame({ ctx, ...size, seconds: at });
		};
		if (!isPlaying) {
			draw(poster);
			return;
		}
		let request = 0;
		const started = performance.now();
		const tick = (now: number) => {
			draw(((now - started) / 1000) % seconds);
			request = requestAnimationFrame(tick);
		};
		request = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(request);
	}, [paint, isNear, isPlaying, poster, seconds, size]);

	return (
		<>
			{!paint && <span aria-hidden="true" className="absolute inset-0 animate-pulse bg-white/10 motion-reduce:animate-none" />}
			<canvas
				ref={canvasRef}
				role="img"
				aria-label={label}
				className={cn("block size-full transition-opacity duration-200", paint ? "opacity-100" : "opacity-0", className)}
			/>
		</>
	);
}
