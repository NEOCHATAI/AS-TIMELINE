"use client";

import { X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { useStock } from "../store";
import type { StockItem } from "../types";
import { stopDownload } from "./actions";

/** Undefined when nothing is on its way, null while its size isn't known. */
export const useDownloadShare = ({ item }: { item: StockItem }) => useStock((state) => state.progress[item.id]);

/** Covers a card while its file is fetched. A click stops it. */
export function DownloadOverlay({ item }: { item: StockItem }) {
	const share = useDownloadShare({ item });
	if (share === undefined) return null;
	return (
		<button
			type="button"
			aria-label={`Stop downloading ${item.title}`}
			title="Stop"
			onClick={() => stopDownload({ item })}
			className="group/stop absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-black/55 text-[0.7rem] text-white outline-none focus-visible:ring-2 focus-visible:ring-inset"
		>
			<Spinner className="size-5 group-hover/stop:hidden group-focus-visible/stop:hidden" />
			<X className="hidden size-5 group-hover/stop:block group-focus-visible/stop:block" aria-hidden="true" />
			{share !== null && <span className="tabular-nums">{Math.round(share * 100)}%</span>}
		</button>
	);
}
