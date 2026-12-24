"use client";

import { useRef } from "react";
import { Slider } from "@/components/ui/slider";

/** A trackball: pull towards a colour to push the picture that way. */
export function ColorWheel({
	label,
	hue,
	amount,
	level,
	onPreview,
	onCommit,
	disabled,
}: {
	label: string;
	/** 0..360 */
	hue: number;
	/** 0..100 */
	amount: number;
	/** -100..100 */
	level: number;
	onPreview: (value: { hue: number; amount: number; level: number }) => void;
	onCommit: () => void;
	disabled?: boolean;
}) {
	const discRef = useRef<HTMLDivElement>(null);
	const start = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
	const angle = (hue * Math.PI) / 180;
	const x = Math.sin(angle) * (amount / 100);
	const y = -Math.cos(angle) * (amount / 100);
	const isNeutral = amount === 0 && level === 0;

	const place = (nx: number, ny: number) => {
		const reach = Math.min(1, Math.hypot(nx, ny));
		const nextHue = reach < 0.004 ? hue : ((Math.atan2(nx, -ny) * 180) / Math.PI + 360) % 360;
		onPreview({ hue: Math.round(nextHue), amount: Math.round(reach * 100), level });
	};

	const reset = () => {
		onPreview({ hue: 0, amount: 0, level: 0 });
		onCommit();
	};

	return (
		<div className="flex min-w-0 flex-col items-center gap-2" aria-disabled={disabled}>
			<div className="flex w-full items-center justify-between px-1">
				<span className="text-xs font-semibold">{label}</span>
				<button
					type="button"
					className="text-muted-foreground hover:text-foreground cursor-pointer text-[0.68rem] disabled:opacity-0"
					disabled={isNeutral || disabled}
					onClick={reset}
				>
					Reset
				</button>
			</div>
			<div
				ref={discRef}
				role="slider"
				tabIndex={disabled ? -1 : 0}
				aria-label={`${label} colour`}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={amount}
				aria-valuetext={amount === 0 ? "Neutral" : `Hue ${hue} degrees, strength ${amount}`}
				data-testid={`wheel-${label.toLowerCase()}`}
				className="focus-visible:ring-ring relative aspect-square w-full max-w-36 cursor-crosshair touch-none rounded-full outline-none focus-visible:ring-2"
				style={{
					background: "conic-gradient(from 0deg, #ff4b4b, #ffd84b, #52e06b, #4be0e0, #4b7bff, #ea4bff, #ff4b4b)",
				}}
				onDoubleClick={reset}
				onPointerDown={(event) => {
					if (event.button !== 0 || disabled) return;
					event.currentTarget.setPointerCapture(event.pointerId);
					start.current = { x: event.clientX, y: event.clientY, px: x, py: y };
				}}
				onPointerMove={(event) => {
					const from = start.current;
					const disc = discRef.current;
					if (!from || !disc) return;
					// Moves are relative and geared down, like a real trackball. Shift moves 1:1.
					const reach = (disc.offsetWidth / 2) * (event.shiftKey ? 1 : 2.2);
					place(from.px + (event.clientX - from.x) / reach, from.py + (event.clientY - from.y) / reach);
				}}
				onPointerUp={() => {
					if (!start.current) return;
					start.current = null;
					onCommit();
				}}
				onKeyDown={(event) => {
					const step = event.shiftKey ? 0.05 : 0.01;
					const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
					if (!move) return;
					event.preventDefault();
					event.stopPropagation();
					place(x + move[0], y + move[1]);
					onCommit();
				}}
			>
				<div
					className="absolute inset-[5px] rounded-full"
					style={{
						background: "radial-gradient(circle, color-mix(in srgb, var(--background) 100%, #808080 22%) 0%, color-mix(in srgb, var(--background) 82%, transparent) 78%, color-mix(in srgb, var(--background) 60%, transparent) 100%)",
						boxShadow: "inset 0 2px 8px rgba(0,0,0,.35), inset 0 0 0 .5px rgba(255,255,255,.12)",
					}}
				>
					<div className="bg-foreground/15 absolute inset-x-0 top-1/2 h-px" />
					<div className="bg-foreground/15 absolute inset-y-0 left-1/2 w-px" />
				</div>
				<div
					className="pointer-events-none absolute size-4 rounded-full border-2 border-white shadow-[0_1px_5px_rgba(0,0,0,.5)]"
					style={{
						left: `calc(50% + ${x * 44}% - 8px)`,
						top: `calc(50% + ${y * 44}% - 8px)`,
						background: amount === 0 ? "#9a9aa0" : `hsl(${hue} 90% 58%)`,
					}}
				/>
			</div>
			<Slider
				aria-label={`${label} brightness`}
				min={-100}
				max={100}
				step={1}
				value={[level]}
				disabled={disabled}
				onValueChange={([next]) => onPreview({ hue, amount, level: next })}
				onValueCommit={onCommit}
				className="px-1"
			/>
		</div>
	);
}
