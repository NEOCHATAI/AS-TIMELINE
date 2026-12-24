"use client";

import { type ComponentProps, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/utils/ui";

const BEZEL = 16;
const DEPTH = 34;
const FROST = 1.5;

/** How far a ray is pushed sideways at each step in from the rim (Snell's law on a squircle edge). */
function bendProfile(bezel: number, ior = 1.5) {
	const height = (x: number) => (1 - (1 - x) ** 4) ** 0.25;
	return Array.from({ length: 128 }, (_, index) => {
		const x = (index + 0.5) / 128;
		const step = 1e-3;
		const slope =
			((height(Math.min(1, x + step)) - height(Math.max(0, x - step))) / (2 * step)) * (DEPTH / bezel);
		const incoming = Math.atan(slope);
		const refracted = Math.asin(Math.sin(incoming) / ior);
		return Math.tan(incoming - refracted) * (height(x) * DEPTH + DEPTH * 0.35);
	});
}

/** A displacement map for a rounded slab: flat in the middle, bending light near the rim. */
function lensMap({ width, height, radius }: { width: number; height: number; radius: number }) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context) return null;
	const image = context.createImageData(width, height);
	const r = Math.min(radius, width / 2, height / 2);
	const bezel = Math.max(4, Math.min(BEZEL, Math.min(width, height) / 2));
	const push = bendProfile(bezel);
	const strongest = Math.min(Math.max(...push), bezel * 2.4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const px = x + 0.5;
			const py = y + 0.5;
			let nx = px - Math.max(r, Math.min(width - r, px));
			let ny = py - Math.max(r, Math.min(height - r, py));
			const length = Math.hypot(nx, ny);
			let depth: number;
			if (length > 0) {
				depth = r - length;
				nx /= length;
				ny /= length;
			} else {
				const edges = [px, width - px, py, height - py];
				depth = Math.min(...edges);
				const side = edges.indexOf(depth);
				nx = side === 0 ? -1 : side === 1 ? 1 : 0;
				ny = side === 2 ? -1 : side === 3 ? 1 : 0;
			}
			const bend =
				depth >= 0 && depth < bezel
					? Math.min(1, push[Math.min(127, Math.floor((depth / bezel) * 128))] / strongest)
					: 0;
			const index = (y * width + x) * 4;
			image.data[index] = 128 - nx * bend * 127;
			image.data[index + 1] = 128 - ny * bend * 127;
			image.data[index + 2] = 128;
			image.data[index + 3] = 255;
		}
	}
	context.putImageData(image, 0, 0);
	return { url: canvas.toDataURL(), scale: strongest * 2 };
}

let isLit = false;

/** One listener for every pane: its rim catches the light nearest the pointer. */
function followPointerLight() {
	if (isLit) return;
	isLit = true;
	let queued: PointerEvent | null = null;
	window.addEventListener(
		"pointermove",
		(event) => {
			if (queued) {
				queued = event;
				return;
			}
			queued = event;
			requestAnimationFrame(() => {
				const at = queued as PointerEvent;
				queued = null;
				if (at.buttons !== 0 || !(at.target instanceof Element)) return;
				const pane = at.target.closest<HTMLElement>(".glass, [data-radix-popper-content-wrapper] > *");
				if (!pane) return;
				const box = pane.getBoundingClientRect();
				pane.style.setProperty("--lx", `${(((at.clientX - box.left) / box.width) * 100).toFixed(1)}%`);
				pane.style.setProperty("--ly", `${(((at.clientY - box.top) / box.height) * 100).toFixed(1)}%`);
			});
		},
		{ passive: true },
	);
}

/**
 * A floating control made of glass that really refracts the content behind it.
 * Use it for small controls over moving pictures; resting panels use `.panel`.
 */
export function LiquidGlass({ className, children, style, ...props }: ComponentProps<"div">) {
	const ref = useRef<HTMLDivElement>(null);
	const id = `lens-${useId().replace(/[^a-z0-9]/gi, "")}`;
	const [lens, setLens] = useState<{ url: string; scale: number; width: number; height: number } | null>(null);

	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) return;
		followPointerLight();
		let last = "";
		const measure = () => {
			const width = Math.round(element.offsetWidth);
			const height = Math.round(element.offsetHeight);
			const key = `${width}x${height}`;
			if (key === last || width < 8 || height < 8) return;
			last = key;
			const radius = Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
			const map = lensMap({ width, height, radius });
			if (map) setLens({ ...map, width, height });
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	return (
		<div
			ref={ref}
			className={cn("glass", className)}
			data-lens={lens ? "" : undefined}
			style={{ ...style, ...(lens ? { ["--lens" as string]: `url(#${id})` } : {}) }}
			{...props}
		>
			{lens && (
				<svg className="pointer-events-none absolute size-0" aria-hidden="true">
					<filter id={id} x="0" y="0" width={lens.width} height={lens.height} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
						<feGaussianBlur in="SourceGraphic" stdDeviation={FROST} result="soft" />
						<feImage href={lens.url} x="0" y="0" width={lens.width} height={lens.height} result="map" preserveAspectRatio="none" />
						<feDisplacementMap in="soft" in2="map" scale={lens.scale} xChannelSelector="R" yChannelSelector="G" result="bent" />
						<feColorMatrix in="bent" type="saturate" values="1.35" />
					</filter>
				</svg>
			)}
			{children}
		</div>
	);
}
