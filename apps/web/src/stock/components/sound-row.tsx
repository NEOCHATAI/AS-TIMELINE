"use client";

import { MusicNote01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Play, Plus, Square } from "lucide-react";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEditor } from "@/editor/use-editor";
import { formatSeconds } from "../format";
import { useListening } from "../listen";
import type { StockItem } from "../types";
import { addStock, stockDragData, toggleListening } from "./actions";
import { useDownloadShare } from "./download-overlay";
import { ItemCredit } from "./item-credit";

/** A sound from the results: listen, drag it to the timeline or press plus. */
export function SoundRow({ item }: { item: StockItem }) {
	const editor = useEditor();
	const isPlaying = useListening(({ id }) => id === item.id);
	const isFetching = useDownloadShare({ item }) !== undefined;
	return (
		<li className="flex items-center gap-1.5">
			<Button
				variant="ghost"
				size="icon"
				className="size-7 shrink-0"
				aria-label={isPlaying ? `Stop ${item.title}` : `Listen to ${item.title}`}
				title={isPlaying ? "Stop" : "Listen"}
				onClick={() => void toggleListening({ item })}
			>
				{isFetching ? <Spinner /> : isPlaying ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
			</Button>
			<div className="min-w-0 flex-1">
				<DraggableItem
					variant="compact"
					name={item.title}
					className="h-6 gap-1.5 px-0"
					dragData={stockDragData({ editor, item })}
					preview={
						<span className="bg-accent text-muted-foreground flex size-full items-center justify-center">
							<HugeiconsIcon icon={MusicNote01Icon} className="size-3.5" />
						</span>
					}
				/>
				<ItemCredit item={item} />
			</div>
			{item.seconds !== undefined && <span className="text-muted-foreground shrink-0 text-[0.65rem] tabular-nums">{formatSeconds({ seconds: item.seconds })}</span>}
			<Button
				size="icon"
				className="size-6 shrink-0"
				aria-label={`Add ${item.title} to the timeline`}
				title="Add to the timeline"
				disabled={isFetching}
				onClick={() => void addStock({ editor, item, place: { startTime: editor.playback.getCurrentTime() } })}
			>
				<Plus />
			</Button>
		</li>
	);
}
