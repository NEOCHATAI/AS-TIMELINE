"use client";

import { useEffect, useState } from "react";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { useEditor } from "@/editor/use-editor";
import { formatSeconds } from "../format";
import { stockPicture } from "../pictures";
import type { StockItem } from "../types";
import { addStock, stockDragData } from "./actions";
import { DownloadOverlay } from "./download-overlay";
import { ItemCredit } from "./item-credit";

/** A photo or video from the results. Drag it to the timeline or press plus. */
export function PictureCard({ item }: { item: StockItem }) {
	const editor = useEditor();
	return (
		<div className="flex min-w-0 flex-col gap-0.5">
			<DraggableItem
				name={item.title}
				containerClassName="w-full"
				dragData={stockDragData({ editor, item })}
				onAddToTimeline={({ currentTime }) => void addStock({ editor, item, place: { startTime: currentTime } })}
				preview={
					<>
						<Picture url={item.pictureUrl} />
						{item.seconds !== undefined && (
							<span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-1.5 text-[0.65rem] text-white tabular-nums">{formatSeconds({ seconds: item.seconds })}</span>
						)}
						<DownloadOverlay item={item} />
					</>
				}
			/>
			<ItemCredit item={item} />
		</div>
	);
}

function Picture({ url }: { url: string | null }) {
	const [address, setAddress] = useState<string | null>(null);
	useEffect(() => {
		if (!url) return;
		let isGone = false;
		void stockPicture({ url }).then((found) => {
			if (!isGone) setAddress(found);
		});
		return () => {
			isGone = true;
		};
	}, [url]);
	// The name is written below it, so the picture itself has nothing to add.
	return address ? <img src={address} alt="" draggable={false} className="size-full object-cover" /> : <div className="size-full" />;
}
