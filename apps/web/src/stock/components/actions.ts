"use client";

import { toast } from "sonner";
import type { EditorCore } from "@/core";
import type { MediaDragData } from "@/timeline/drag";
import { addStockToMedia, insertStock, type StockPlace } from "../add";
import { creditsText, usedCredits } from "../credits";
import { stockHost } from "../host";
import { needsCredit } from "../licences";
import { heardFile, listenTo, stopListening, useListening } from "../listen";
import { StockError, type StockItem } from "../types";

function explain({ error, title }: { error: unknown; title: string }): void {
	if (!(error instanceof StockError)) console.error(title, error);
	toast.error(title, { description: error instanceof StockError ? error.message : "Try again." });
}

export async function addStock({ editor, item, place }: { editor: EditorCore; item: StockItem; place: StockPlace }): Promise<void> {
	try {
		const asset = await addStockToMedia({ editor, item, file: heardFile({ item }) });
		if (!asset) return;
		insertStock({ editor, asset, place });
		if (needsCredit(item.licence)) {
			// One message, however many are added.
			toast("Credit the author when you publish", { id: "stock-credit", description: "“Copy credits” gives you the text for the description." });
		}
	} catch (error) {
		explain({ error, title: "Couldn't add it" });
	}
}

export function stockDragData({ editor, item }: { editor: EditorCore; item: StockItem }): MediaDragData {
	return { type: "media", id: item.id, name: item.title, mediaType: item.kind, onDrop: (place) => void addStock({ editor, item, place }) };
}

export function stopDownload({ item }: { item: StockItem }): void {
	void stockHost()?.cancel(item.id);
}

export async function toggleListening({ item }: { item: StockItem }): Promise<void> {
	if (useListening.getState().id === item.id) {
		stopListening();
		stopDownload({ item });
		return;
	}
	try {
		await listenTo({ item });
	} catch (error) {
		explain({ error, title: "Couldn't play it" });
	}
}

export async function copyCredits({ editor }: { editor: EditorCore }): Promise<void> {
	const credits = usedCredits({ scenes: editor.scenes.getScenes(), assets: editor.media.getAssets() });
	if (credits.length === 0) {
		toast("Nothing from Stock is on the timeline yet");
		return;
	}
	try {
		await navigator.clipboard.writeText(creditsText({ credits }));
		toast.success("Credits copied. Paste them into the video's description.");
	} catch (error) {
		explain({ error, title: "Couldn't copy the credits" });
	}
}
