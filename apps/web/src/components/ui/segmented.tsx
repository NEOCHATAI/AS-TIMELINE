"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/utils/ui";

export interface Segment<T extends string> {
	value: T;
	label: string;
	icon?: ReactNode;
	/** Hide the words, keep them for screen readers and the tooltip. */
	iconOnly?: boolean;
	title?: string;
}

/** A segmented control whose selected lens slides to the new choice. */
export function Segmented<T extends string>({
	value,
	onChange,
	items,
	label,
	className,
	isFloating = false,
}: {
	value: T;
	onChange: (value: T) => void;
	items: readonly Segment<T>[];
	label: string;
	className?: string;
	isFloating?: boolean;
}) {
	const listRef = useRef<HTMLDivElement>(null);
	const [thumb, setThumb] = useState<{ x: number; width: number } | null>(null);

	useLayoutEffect(() => {
		const list = listRef.current;
		if (!list) return;
		const measure = () => {
			const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
			setThumb(active ? { x: active.offsetLeft, width: active.offsetWidth } : null);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(list);
		return () => observer.disconnect();
	}, [value, items.length]);

	const move = (step: number) => {
		const index = items.findIndex((item) => item.value === value);
		const next = items[(index + step + items.length) % items.length];
		onChange(next.value);
		listRef.current?.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus();
	};

	return (
		<div
			ref={listRef}
			role="tablist"
			aria-label={label}
			className={cn("segmented", isFloating && "is-floating", className)}
		>
			{thumb && (
				<span
					className="segmented-thumb"
					style={{ width: thumb.width, translate: `${thumb.x}px 0` }}
					aria-hidden="true"
				/>
			)}
			{items.map((item) => {
				const isActive = item.value === value;
				return (
					<button
						key={item.value}
						type="button"
						role="tab"
						aria-selected={isActive}
						aria-label={item.label}
						data-value={item.value}
						title={item.title ?? (item.iconOnly ? item.label : undefined)}
						tabIndex={isActive ? 0 : -1}
						className="segmented-item"
						onClick={() => onChange(item.value)}
						onKeyDown={(event) => {
							if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
							event.preventDefault();
							event.stopPropagation();
							move(event.key === "ArrowRight" ? 1 : -1);
						}}
					>
						{item.icon}
						{!item.iconOnly && <span className="truncate">{item.label}</span>}
					</button>
				);
			})}
		</div>
	);
}
