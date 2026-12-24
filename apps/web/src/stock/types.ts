import type { Licence } from "./licences";

export type StockKind = "image" | "video" | "audio";
export type StockService = "commons" | "nasa" | "openverse";

export interface StockFile {
	url: string;
	/** Bigger than this and the next file is tried instead. */
	maxBytes?: number;
}

/** What to ask the desktop shell for. It builds the address itself (see shell/src/stock-rules.mjs). */
export type StockQuery =
	| { type: "openverse"; kind: "image" | "audio"; query: string; page: number; withShareAlike: boolean }
	| { type: "commons-search"; kind: StockKind; query: string; page: number; withShareAlike: boolean }
	| { type: "commons-files"; ids: number[]; width: 330 | 1920 | 3840 }
	| { type: "nasa-search"; kind: "image" | "video"; query: string; page: number }
	| { type: "nasa-files"; id: string };

export interface StockAnswer {
	/** 0 when there was no answer at all. */
	status: number;
	data: unknown;
}

export type AskStock = (query: StockQuery) => Promise<StockAnswer>;

export interface StockItem {
	/** Service and its own id, so results of different services never clash. */
	id: string;
	kind: StockKind;
	service: StockService;
	title: string;
	author: string;
	licence: Licence;
	/** Where it is kept, for the credit: "Flickr", "Freesound". */
	site: string;
	/** Its page for people, not the file. */
	pageUrl: string;
	pictureUrl: string | null;
	width?: number;
	height?: number;
	seconds?: number;
	/** Best first. Empty when they have to be looked up. */
	files: StockFile[];
	/** Asked only when the item is used, to keep searching to a few requests. */
	lookup?: Extract<StockQuery, { type: "commons-files" | "nasa-files" }>;
}

export interface StockPage {
	items: StockItem[];
	hasMore: boolean;
}

/** Something to tell the person, in their words. */
export class StockError extends Error {}
