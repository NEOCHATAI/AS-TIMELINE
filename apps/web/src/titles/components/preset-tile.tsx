"use client";

import { useState } from "react";
import { cn } from "@/utils/ui";
import { AnimatedPreview, type PaintFrame } from "./animated-preview";

/** A gallery item: a live preview over its name. Click to use it. */
export function PresetTile({
	name,
	prepare,
	seconds,
	poster,
	onSelect,
	isActive = false,
	isDisabled = false,
	aspectRatio = 16 / 10,
	surfaceClassName,
	testId,
}: {
	name: string;
	prepare: () => Promise<PaintFrame>;
	seconds: number;
	poster: number;
	onSelect: () => void;
	isActive?: boolean;
	isDisabled?: boolean;
	aspectRatio?: number;
	surfaceClassName?: string;
	testId?: string;
}) {
	const [isPlaying, setIsPlaying] = useState(false);
	return (
		<button
			type="button"
			disabled={isDisabled}
			aria-pressed={isActive}
			title={name}
			aria-label={name}
			data-testid={testId}
			onClick={onSelect}
			onPointerEnter={() => setIsPlaying(true)}
			onPointerLeave={() => setIsPlaying(false)}
			onFocus={() => setIsPlaying(true)}
			onBlur={() => setIsPlaying(false)}
			className="group flex min-w-0 flex-col gap-1 rounded-[11px] text-left outline-none disabled:opacity-50"
		>
			<span
				style={{ aspectRatio }}
				className={cn(
					"relative block w-full overflow-hidden rounded-[11px] bg-[linear-gradient(160deg,#46536a,#232b3b)] shadow-[inset_0_0_0_0.5px_var(--border)] transition-[box-shadow,scale] duration-200 ease-out group-active:scale-[0.97] group-focus-visible:shadow-[0_0_0_2px_var(--primary)]",
					isActive ? "shadow-[0_0_0_2px_var(--primary)]" : "group-hover:shadow-[0_0_0_1.5px_color-mix(in_oklab,var(--primary)_55%,transparent)]",
					surfaceClassName,
				)}
			>
				<AnimatedPreview prepare={prepare} seconds={seconds} poster={poster} label={name} isPlaying={isPlaying} />
			</span>
			<span className={cn("w-full truncate px-0.5 text-[0.7rem]", isActive ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{name}</span>
		</button>
	);
}
