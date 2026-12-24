import { create } from "zustand";
import { fetchStockFile } from "./add";
import type { StockItem } from "./types";

const KEPT = 12;

/** Sounds that were listened to, so adding one doesn't fetch it again. */
const heard = new Map<string, File>();
let player: HTMLAudioElement | null = null;

/** The sound that is playing or being fetched to play. */
export const useListening = create<{ id: string | null }>()(() => ({ id: null }));

export const heardFile = ({ item }: { item: StockItem }) => heard.get(item.id) ?? null;

export function stopListening(): void {
	if (player) {
		player.pause();
		URL.revokeObjectURL(player.src);
		player = null;
	}
	useListening.setState({ id: null });
}

export async function listenTo({ item }: { item: StockItem }): Promise<void> {
	stopListening();
	useListening.setState({ id: item.id });
	try {
		const file = heard.get(item.id) ?? (await fetchStockFile({ item }));
		if (file) {
			heard.set(item.id, file);
			if (heard.size > KEPT) heard.delete([...heard.keys()][0]);
		}
		// Someone may have picked another sound while this one was on its way.
		if (useListening.getState().id !== item.id) return;
		if (!file) {
			stopListening();
			return;
		}
		player = new Audio(URL.createObjectURL(file));
		player.onended = stopListening;
		await player.play();
	} catch (error) {
		if (useListening.getState().id === item.id) stopListening();
		throw error;
	}
}
