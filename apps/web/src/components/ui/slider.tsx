"use client";

import * as React from "react";
import { Slider as SliderPrimitive } from "radix-ui";

import { cn } from "@/utils/ui";

const Slider = React.forwardRef<
	React.ElementRef<typeof SliderPrimitive.Root>,
	React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> & {
		className?: string;
	}
>(({ className, ...props }, ref) => {
	const { min = 0, max = 100, value, onValueChange, onValueCommit, ...rest } = props;
	// On a key press Radix says "done" before it says what changed. Turned round
	// here, so a setting is always shown first and saved after.
	const alreadyTold = React.useRef<string | null>(null);
	const change = (next: number[]) => {
		if (alreadyTold.current !== String(next)) onValueChange?.(next);
	};
	const commit = (next: number[]) => {
		if (value && String(next) !== String(value)) {
			onValueChange?.(next);
			alreadyTold.current = String(next);
			queueMicrotask(() => {
				alreadyTold.current = null;
			});
		}
		onValueCommit?.(next);
	};
	// A range that crosses zero fills from zero, so "nothing" looks like nothing.
	const isTwoSided = min < 0 && max > 0 && value?.length === 1;
	const at = (point: number) => ((point - min) / (max - min)) * 100;
	const from = isTwoSided ? Math.min(at(0), at(value[0])) : 0;
	const to = isTwoSided ? Math.max(at(0), at(value[0])) : 0;
	return (
	<SliderPrimitive.Root
		ref={ref}
		className={cn(
			"relative flex w-full touch-none items-center select-none",
			className,
		)}
		{...rest}
		min={min}
		max={max}
		value={value}
		onValueChange={change}
		onValueCommit={commit}
	>
		<SliderPrimitive.Track className="slider-track grow">
			{isTwoSided ? (
				<span className="bg-primary absolute h-full" style={{ left: `${from}%`, width: `${to - from}%` }} />
			) : (
				<SliderPrimitive.Range className="bg-primary absolute h-full rounded-full" />
			)}
		</SliderPrimitive.Track>
		<SliderPrimitive.Thumb aria-label={props["aria-label"]} className="slider-knob focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50" />
	</SliderPrimitive.Root>
	);
});
Slider.displayName = SliderPrimitive.Root.displayName;

export { Slider };
