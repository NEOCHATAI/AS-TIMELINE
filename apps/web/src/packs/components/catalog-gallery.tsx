"use client";

import { FavouriteIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { invokeAction } from "@/actions";
import { Button } from "@/components/ui/button";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/utils/ui";
import { type CatalogEntry, onThumbnailsReady, uninstallItem } from "..";
import { useFavourites } from "../favourites";

const FAVOURITES = "Favourites";
const IMPORTED = "Yours";
const ALL = "All";

function matches({ entry, words }: { entry: CatalogEntry; words: readonly string[] }): boolean {
	const text = [entry.name, entry.category, entry.description ?? "", ...entry.keywords].join(" ").toLowerCase();
	return words.every((word) => text.includes(word));
}

/** Search, categories and tiles for anything in the catalogue. */
export function CatalogGallery({
	noun,
	entries,
	categories,
	children,
}: {
	/** "effect" or "transition", for labels. */
	noun: string;
	entries: readonly CatalogEntry[];
	/** The order to show them in; others follow. */
	categories: readonly string[];
	children: (entry: CatalogEntry) => ReactNode;
}) {
	const favourites = useFavourites((state) => state.types);
	const [query, setQuery] = useState("");
	const [chosen, setChosen] = useState(ALL);
	const search = useDeferredValue(query);

	const names = useMemo(() => [...new Set([...categories, ...entries.map(({ category }) => category)])].filter((name) => entries.some(({ category }) => category === name)), [categories, entries]);
	const hasImported = entries.some(({ origin }) => origin === "imported");
	const hasFavourites = entries.some(({ type }) => favourites.includes(type));
	const chips = [ALL, ...(hasFavourites ? [FAVOURITES] : []), ...(hasImported ? [IMPORTED] : []), ...names];
	const active = chips.includes(chosen) ? chosen : ALL;

	const groups = useMemo(() => {
		const words = search.toLowerCase().split(/\s+/).filter(Boolean);
		const found = entries.filter(
			(entry) =>
				(active === ALL ||
					(active === FAVOURITES && favourites.includes(entry.type)) ||
					(active === IMPORTED && entry.origin === "imported") ||
					entry.category === active) &&
				matches({ entry, words }),
		);
		return names.map((name) => ({ name, items: found.filter(({ category }) => category === name) })).filter(({ items }) => items.length > 0);
	}, [entries, names, active, favourites, search]);

	return (
		<div className="flex flex-col gap-3">
			<div className="flex gap-1.5">
				<div className="min-w-0 flex-1">
					<Input
						size="sm"
						value={query}
						placeholder={`Search ${entries.length} ${noun}s`}
						aria-label={`Search ${noun}s`}
						showClearIcon
						onClear={() => setQuery("")}
						onChange={(event) => setQuery(event.target.value)}
					/>
				</div>
				<Button
					variant="outline"
					size="sm"
					className="shrink-0"
					title="Add LUTs, ISF and GLSL shaders, DCTL files or a zip of them"
					onClick={() => invokeAction("import-media")}
				>
					Import
				</Button>
			</div>
			<div className="scrollbar-hidden -mx-3 flex gap-1.5 overflow-x-auto px-3" role="group" aria-label="Categories">
				{chips.map((name) => (
					<button
						key={name}
						type="button"
						aria-pressed={active === name}
						onClick={() => setChosen(name)}
						className={cn(
							"h-6 shrink-0 rounded-full px-2.5 text-[0.7rem] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-primary/50",
							active === name ? "bg-primary text-primary-foreground" : "bg-accent text-muted-foreground hover:text-foreground",
						)}
					>
						{name}
					</button>
				))}
			</div>
			{groups.length === 0 && <p className="text-muted-foreground py-8 text-center text-xs">Nothing matches “{search}”.</p>}
			{groups.map(({ name, items }) => (
				<section key={name} className="flex flex-col gap-2">
					{(active === ALL || active === FAVOURITES || active === IMPORTED) && <h3 className="text-muted-foreground text-xs">{name}</h3>}
					<div className="grid grid-cols-[repeat(auto-fill,minmax(5.6rem,1fr))] gap-2">
						{items.map((entry) => (
							<EntryMenu key={entry.type} entry={entry}>
								{children(entry)}
							</EntryMenu>
						))}
					</div>
				</section>
			))}
		</div>
	);
}

/** Right-click: keep at hand, see where it comes from, remove what was imported. */
function EntryMenu({ entry, children }: { entry: CatalogEntry; children: ReactNode }) {
	const isFavourite = useFavourites((state) => state.types.includes(entry.type));
	const toggle = useFavourites((state) => state.toggle);
	const credit = [entry.author, entry.licence].filter(Boolean).join(", ");
	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>
				<div className="relative min-w-0 [contain-intrinsic-size:auto_7.5rem] [content-visibility:auto]">
					{children}
					{isFavourite && (
						<HugeiconsIcon icon={FavouriteIcon} className="pointer-events-none absolute top-1.5 left-1.5 size-3 fill-white text-white drop-shadow" aria-hidden />
					)}
				</div>
			</ContextMenuTrigger>
			<ContextMenuContent>
				<ContextMenuItem onClick={() => toggle(entry.type)}>{isFavourite ? "Remove from favourites" : "Add to favourites"}</ContextMenuItem>
				{entry.origin === "imported" && (
					<ContextMenuItem
						variant="destructive"
						onClick={() =>
							void uninstallItem(entry.type).then((removed) =>
								removed ? toast.success(`Removed ${entry.name}`) : toast.error(`${entry.name} couldn't be removed`),
							)
						}
					>
						Remove from the app
					</ContextMenuItem>
				)}
				<ContextMenuSeparator />
				<p className="text-muted-foreground max-w-56 px-2.5 py-1 text-xs">
					{entry.description && <span className="text-foreground block pb-1">{entry.description}</span>}
					From {entry.source}
					{credit && `. ${credit}`}
				</p>
			</ContextMenuContent>
		</ContextMenu>
	);
}

/** A picture of an effect or transition that plays under the pointer. Drawn only once it is on screen. */
export function CatalogThumbnail({ draw, size, label }: { draw: (args: { canvas: HTMLCanvasElement; seconds?: number }) => void; size: number; label: string }) {
	const ref = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = ref.current;
		if (!canvas) return;
		const tile = canvas.closest<HTMLElement>("[data-tile]") ?? canvas;
		let frame = 0;
		let isVisible = false;
		let isDrawn = false;
		const still = () => {
			if (!isVisible || frame) return;
			draw({ canvas });
			isDrawn = true;
		};
		const play = () => {
			const started = performance.now();
			const tick = (now: number) => {
				draw({ canvas, seconds: (now - started) / 1000 });
				frame = requestAnimationFrame(tick);
			};
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(tick);
		};
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
			still();
		};
		const observer = new IntersectionObserver(([entry]) => {
			isVisible = entry.isIntersecting;
			if (!isDrawn) still();
		});
		observer.observe(canvas);
		const stopListening = onThumbnailsReady(still);
		tile.addEventListener("pointerenter", play);
		tile.addEventListener("pointerleave", stop);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
			stopListening();
			tile.removeEventListener("pointerenter", play);
			tile.removeEventListener("pointerleave", stop);
		};
	}, [draw]);

	return <canvas ref={ref} width={size} height={size} className="size-full" aria-label={label} role="img" />;
}
