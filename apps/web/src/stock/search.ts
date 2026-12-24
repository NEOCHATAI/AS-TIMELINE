import { searchCommons } from "./providers/commons";
import { searchNasa } from "./providers/nasa";
import { searchOpenverse } from "./providers/openverse";
import type { AskStock, StockItem, StockKind, StockPage, StockService } from "./types";

export const SERVICE_NAMES: Record<StockService, string> = { commons: "Wikimedia Commons", nasa: "NASA", openverse: "Openverse" };

/** Where each search goes. */
export const SERVICES: Record<StockKind, readonly StockService[]> = {
	image: ["commons", "nasa"],
	video: ["commons", "nasa"],
	audio: ["openverse", "commons"],
};

/** Asked only with a button: it gives out few searches a day, and sounds need them more. */
export const EXTRA_SERVICES: Record<StockKind, readonly StockService[]> = { image: ["openverse"], video: [], audio: [] };

export interface StockSearch {
	kind: StockKind;
	query: string;
	withShareAlike: boolean;
}

export function searchService({ ask, service, page, search }: { ask: AskStock; service: StockService; page: number; search: StockSearch }): Promise<StockPage> {
	const { kind, query, withShareAlike } = search;
	const nothing = Promise.resolve<StockPage>({ items: [], hasMore: false });
	switch (service) {
		case "commons":
			return searchCommons({ ask, kind, query, page, withShareAlike });
		case "nasa":
			return kind === "audio" ? nothing : searchNasa({ ask, kind, query, page });
		case "openverse":
			return kind === "video" ? nothing : searchOpenverse({ ask, kind, query, page, withShareAlike });
	}
}

/** The same work can be in two libraries. The first one stays. */
export function withoutRepeats({ items }: { items: readonly StockItem[] }): StockItem[] {
	const seen = new Set<string>();
	return items.filter(({ id, pageUrl }) => {
		if (seen.has(id) || seen.has(pageUrl)) return false;
		seen.add(id).add(pageUrl);
		return true;
	});
}

/** "Wikimedia Commons and NASA" */
export const serviceList = ({ kind }: { kind: StockKind }) => SERVICES[kind].map((service) => SERVICE_NAMES[service]).join(" and ");
