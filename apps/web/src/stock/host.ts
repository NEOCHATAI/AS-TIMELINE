import type { AskStock, StockAnswer, StockKind, StockQuery } from "./types";

export type DownloadProblem = "cancelled" | "offline" | "not-allowed" | "not-found" | "busy" | "too-big" | "wrong-type" | "failed";

export type DownloadResult = { ok: true; token: string; url: string; mimeType: string; bytes: number } | { ok: false; reason: DownloadProblem };

export interface DownloadProgress {
	id: string;
	received: number;
	total: number | null;
}

/** The part of the desktop shell this needs (see shell/src/preload.cjs). It does all the fetching. */
export interface StockHost {
	search(query: StockQuery): Promise<StockAnswer>;
	picture(url: string): Promise<{ type: string; bytes: Uint8Array<ArrayBuffer> } | null>;
	download(file: { id: string; url: string; kind: StockKind; maxBytes?: number }): Promise<DownloadResult>;
	cancel(id: string): Promise<void>;
	release(token: string): Promise<void>;
	onProgress(handler: (progress: DownloadProgress) => void): () => void;
}

/** Null in a plain browser, which may not read files of other sites. */
export function stockHost(): StockHost | null {
	if (typeof window === "undefined") return null;
	return (window as Window & { asHost?: { stock?: StockHost } }).asHost?.stock ?? null;
}

export const askStock: AskStock = async (query) => (await stockHost()?.search(query)) ?? { status: 0, data: null };
