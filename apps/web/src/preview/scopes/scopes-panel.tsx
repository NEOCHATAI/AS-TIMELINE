"use client";

import { useEffect, useRef, useState } from "react";
import { frameTap } from "@/services/renderer/frame-tap";
import { cn } from "@/utils/ui";
import {
	analyzeFrame,
	SKIN_LINE_DEGREES,
	type ScopeData,
	VECTOR_SIZE,
	vectorTargets,
	WAVE_ROWS,
} from "./analyze";
import { type ScopeMode, useScopesStore } from "./scopes-store";

const SCOPE_WIDTH = 256;
const MODES: Array<{ id: ScopeMode; label: string }> = [
	{ id: "waveform", label: "Waveform" },
	{ id: "parade", label: "Parade" },
	{ id: "vectorscope", label: "Vector" },
	{ id: "histogram", label: "Histogram" },
];

function clear(ctx: CanvasRenderingContext2D, width: number, height: number) {
	ctx.fillStyle = "#06101a";
	ctx.fillRect(0, 0, width, height);
}

function drawWaveGrid(ctx: CanvasRenderingContext2D, width: number, height: number) {
	ctx.strokeStyle = "rgba(160, 200, 255, 0.18)";
	ctx.fillStyle = "rgba(160, 200, 255, 0.55)";
	ctx.font = "9px sans-serif";
	ctx.lineWidth = 1;
	for (const level of [0, 25, 50, 75, 100]) {
		const y = Math.round(((100 - level) / 100) * (height - 1)) + 0.5;
		ctx.beginPath();
		ctx.moveTo(0, y);
		ctx.lineTo(width, y);
		ctx.stroke();
		ctx.fillText(String(level), 2, Math.min(height - 2, Math.max(9, y - 2)));
	}
}

function drawWaveform(canvas: HTMLCanvasElement, data: ScopeData, parade: boolean) {
	const ctx = canvas.getContext("2d");
	if (!ctx) return;
	const width = canvas.width;
	const height = canvas.height;
	clear(ctx, width, height);
	// Waveform rows are WAVE_ROWS tall; draw them stretched to the canvas.
	const rows = new OffscreenCanvas(data.width, WAVE_ROWS);
	const rctx = rows.getContext("2d") as OffscreenCanvasRenderingContext2D;
	const gain = 6 / Math.max(1, data.height / 24);

	const render = (counts: Float32Array, color: [number, number, number], x0: number, w: number) => {
		rctx.fillStyle = "#000";
		rctx.fillRect(0, 0, data.width, WAVE_ROWS);
		const image = rctx.getImageData(0, 0, data.width, WAVE_ROWS);
		for (let i = 0; i < counts.length; i++) {
			if (counts[i] === 0) continue;
			const strength = Math.min(1, 1 - Math.exp(-counts[i] * gain));
			const p = i * 4;
			image.data[p] = color[0] * strength;
			image.data[p + 1] = color[1] * strength;
			image.data[p + 2] = color[2] * strength;
			image.data[p + 3] = 255;
		}
		rctx.putImageData(image, 0, 0);
		ctx.globalCompositeOperation = "lighter";
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(rows, 0, 0, data.width, WAVE_ROWS, x0, 0, w, height);
		ctx.globalCompositeOperation = "source-over";
	};

	if (parade) {
		const third = Math.floor(width / 3);
		render(data.waveR, [255, 70, 70], 0, third);
		render(data.waveG, [70, 255, 110], third, third);
		render(data.waveB, [90, 130, 255], third * 2, width - third * 2);
		ctx.strokeStyle = "rgba(160, 200, 255, 0.25)";
		for (const x of [third, third * 2]) {
			ctx.beginPath();
			ctx.moveTo(x + 0.5, 0);
			ctx.lineTo(x + 0.5, height);
			ctx.stroke();
		}
	} else {
		render(data.waveLuma, [120, 255, 160], 0, width);
	}
	drawWaveGrid(ctx, width, height);
}

function drawVectorscope(canvas: HTMLCanvasElement, data: ScopeData) {
	const ctx = canvas.getContext("2d");
	if (!ctx) return;
	const size = canvas.width;
	clear(ctx, size, canvas.height);
	const centre = size / 2;
	ctx.strokeStyle = "rgba(160, 200, 255, 0.22)";
	ctx.lineWidth = 1;
	for (const radius of [0.25, 0.5, 0.75, 1]) {
		ctx.beginPath();
		ctx.arc(centre, centre, radius * (size / 2 - 2), 0, Math.PI * 2);
		ctx.stroke();
	}
	ctx.beginPath();
	ctx.moveTo(0, centre);
	ctx.lineTo(size, centre);
	ctx.moveTo(centre, 0);
	ctx.lineTo(centre, size);
	ctx.stroke();

	// Skin tones live along this line.
	const angle = (SKIN_LINE_DEGREES * Math.PI) / 180;
	ctx.strokeStyle = "rgba(255, 190, 120, 0.7)";
	ctx.beginPath();
	ctx.moveTo(centre, centre);
	ctx.lineTo(centre + Math.cos(angle) * (size / 2 - 2), centre - Math.sin(angle) * (size / 2 - 2));
	ctx.stroke();

	// Dots.
	const dots = new OffscreenCanvas(VECTOR_SIZE, VECTOR_SIZE);
	const dctx = dots.getContext("2d") as OffscreenCanvasRenderingContext2D;
	dctx.fillStyle = "#000";
	dctx.fillRect(0, 0, VECTOR_SIZE, VECTOR_SIZE);
	const image = dctx.getImageData(0, 0, VECTOR_SIZE, VECTOR_SIZE);
	const gain = 4 / Math.max(1, (data.width * data.height) / 9000);
	for (let i = 0; i < data.vector.length; i++) {
		if (data.vector[i] === 0) continue;
		const strength = Math.min(1, 1 - Math.exp(-data.vector[i] * gain));
		const p = i * 4;
		image.data[p] = 120 * strength + 40;
		image.data[p + 1] = 255 * strength;
		image.data[p + 2] = 160 * strength + 40;
		image.data[p + 3] = 255 * Math.min(1, strength * 1.4);
	}
	dctx.putImageData(image, 0, 0);
	// A soft glow underneath makes single dots easy to see.
	ctx.imageSmoothingEnabled = true;
	ctx.filter = "blur(2.5px)";
	ctx.globalCompositeOperation = "lighter";
	ctx.drawImage(dots, 0, 0, VECTOR_SIZE, VECTOR_SIZE, 0, 0, size, canvas.height);
	ctx.filter = "none";
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(dots, 0, 0, VECTOR_SIZE, VECTOR_SIZE, 0, 0, size, canvas.height);
	ctx.globalCompositeOperation = "source-over";

	for (const target of vectorTargets()) {
		const x = target.x * size;
		const y = target.y * canvas.height;
		ctx.strokeStyle = target.color;
		ctx.fillStyle = target.color;
		ctx.strokeRect(x - 5, y - 5, 10, 10);
		ctx.font = "9px sans-serif";
		ctx.fillText(target.name, x + 8, y + 3);
	}
}

function drawHistogram(canvas: HTMLCanvasElement, data: ScopeData) {
	const ctx = canvas.getContext("2d");
	if (!ctx) return;
	const { width, height } = canvas;
	clear(ctx, width, height);
	const peak = Math.max(
		1,
		...[data.histR, data.histG, data.histB].map((h) => {
			// Ignore the very ends so a clipped pile-up doesn't flatten the rest.
			let best = 0;
			for (let i = 2; i < 254; i++) best = Math.max(best, h[i]);
			return best;
		}),
	);
	ctx.globalCompositeOperation = "lighter";
	const draw = (hist: Uint32Array, color: string) => {
		ctx.fillStyle = color;
		for (let i = 0; i < 256; i++) {
			const h = Math.min(1, hist[i] / peak) * (height - 4);
			ctx.fillRect((i / 256) * width, height - h, Math.ceil(width / 256) + 0.5, h);
		}
	};
	draw(data.histR, "rgba(255, 60, 60, 0.7)");
	draw(data.histG, "rgba(60, 255, 100, 0.7)");
	draw(data.histB, "rgba(80, 110, 255, 0.7)");
	ctx.globalCompositeOperation = "source-over";
	ctx.strokeStyle = "rgba(160, 200, 255, 0.2)";
	for (const t of [0.25, 0.5, 0.75]) {
		ctx.beginPath();
		ctx.moveTo(t * width + 0.5, 0);
		ctx.lineTo(t * width + 0.5, height);
		ctx.stroke();
	}
}

/** Waveform, parade, vectorscope and histogram of the frame on screen. */
export function ScopesPanel() {
	const open = useScopesStore((state) => state.open);
	const mode = useScopesStore((state) => state.mode);
	const setMode = useScopesStore((state) => state.setMode);
	const setOpen = useScopesStore((state) => state.setOpen);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [clip, setClip] = useState({ low: 0, high: 0 });
	const modeRef = useRef(mode);
	modeRef.current = mode;

	useEffect(() => {
		if (!open) return;
		const scratch = document.createElement("canvas");
		const sctx = scratch.getContext("2d", { willReadFrequently: true });
		if (!sctx) return;
		let queued = 0;
		let latest: ScopeData | null = null;

		const paint = () => {
			queued = 0;
			const canvas = canvasRef.current;
			if (!canvas || !latest) return;
			const current = modeRef.current;
			if (current === "waveform" || current === "parade") drawWaveform(canvas, latest, current === "parade");
			else if (current === "vectorscope") drawVectorscope(canvas, latest);
			else drawHistogram(canvas, latest);
		};
		const analyseAndPaint = () => {
			const image = sctx.getImageData(0, 0, scratch.width, scratch.height);
			latest = analyzeFrame(image.data, scratch.width, scratch.height);
			setClip({ low: latest.clippedLow, high: latest.clippedHigh });
			paint();
		};

		let pendingAnalysis = 0;
		const unsubscribe = frameTap.subscribe((source) => {
			const width = SCOPE_WIDTH;
			const height = Math.max(72, Math.round((width * source.height) / Math.max(1, source.width)));
			if (scratch.width !== width || scratch.height !== height) {
				scratch.width = width;
				scratch.height = height;
			}
			// Has to happen right now: the picture is only readable during this call.
			sctx.drawImage(source, 0, 0, width, height);
			if (!pendingAnalysis) {
				pendingAnalysis = window.setTimeout(() => {
					pendingAnalysis = 0;
					analyseAndPaint();
				}, 66);
			}
		});
		frameTap.requestFrame();

		const redraw = () => {
			if (!queued && latest) queued = requestAnimationFrame(paint);
		};
		const unsubscribeMode = useScopesStore.subscribe((state, previous) => {
			if (state.mode !== previous.mode) redraw();
		});
		return () => {
			unsubscribe();
			unsubscribeMode();
			window.clearTimeout(pendingAnalysis);
			if (queued) cancelAnimationFrame(queued);
		};
	}, [open]);

	if (!open) return null;

	const canvasSize =
		mode === "vectorscope" ? { width: 200, height: 200 } : { width: SCOPE_WIDTH * 2, height: 220 };

	return (
		<div
			data-testid="scopes"
			className="glass absolute bottom-14 left-3.5 z-30 flex w-[300px] flex-col gap-2 rounded-[18px] p-2.5"
		>
			<div className="flex items-center gap-1">
				{MODES.map((item) => (
					<button
						key={item.id}
						type="button"
						aria-pressed={mode === item.id}
						onClick={() => setMode(item.id)}
						className={cn(
							"h-6 rounded-md px-2 text-[11px] font-medium transition-colors",
							mode === item.id ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60",
						)}
					>
						{item.label}
					</button>
				))}
				<button
					type="button"
					aria-label="Close scopes"
					onClick={() => setOpen(false)}
					className="text-muted-foreground hover:text-foreground ml-auto px-1 text-base leading-none"
				>
					×
				</button>
			</div>
			<canvas
				ref={canvasRef}
				data-testid="scope-canvas"
				width={canvasSize.width}
				height={canvasSize.height}
				className={cn("rounded-md", mode === "vectorscope" ? "mx-auto h-[200px] w-[200px]" : "h-[110px] w-full")}
			/>
			<p className="text-muted-foreground text-[11px]" data-testid="scope-clipping">
				{clip.high > 0.002 ? `${(clip.high * 100).toFixed(1)}% of the picture is clipped bright. ` : ""}
				{clip.low > 0.05 ? `${(clip.low * 100).toFixed(0)}% has a channel at zero.` : ""}
				{clip.high <= 0.002 && clip.low <= 0.05 ? "Nothing clipped." : ""}
			</p>
		</div>
	);
}
