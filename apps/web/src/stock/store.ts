import { create } from "zustand";
import { askStock } from "./host";
import { EXTRA_SERVICES, SERVICES, searchService, type StockSearch, withoutRepeats } from "./search";
import { StockError, type StockItem, type StockKind, type StockService } from "./types";

export interface StockResults {
	/** What was asked for. The field above can already say something else. */
	search: StockSearch;
	items: StockItem[];
	/** Next page of each service that has more. */
	next: Partial<Record<StockService, number>>;
	/** Services that are only asked on request. */
	extra: readonly StockService[];
	problems: string[];
	/** Services that haven't answered yet. */
	waitingFor: readonly StockService[];
}

interface StockState {
	kind: StockKind;
	query: string;
	withShareAlike: boolean;
	results: Partial<Record<StockKind, StockResults>>;
	/** Share fetched of each item on its way. Null while its size isn't known. */
	progress: Record<string, number | null>;
	change: (values: Partial<Pick<StockState, "kind" | "query" | "withShareAlike">>) => void;
	/** Nothing leaves this computer before this is called. */
	search: () => Promise<void>;
	loadMore: (services?: readonly StockService[]) => Promise<void>;
	setProgress: (id: string, share: number | null | undefined) => void;
}

/** Kept while the app runs, so switching panels doesn't search again. */
export const useStock = create<StockState>()((set, get) => {
	const replace = (kind: StockKind, results: StockResults) => set((state) => ({ results: { ...state.results, [kind]: results } }));

	/** Asks some services for a page each. What one of them has is shown without waiting for the others. */
	async function load({ before, pages }: { before: StockResults; pages: Partial<Record<StockService, number>> }): Promise<void> {
		const { search } = before;
		const { kind } = search;
		const services = [...SERVICES[kind], ...EXTRA_SERVICES[kind]].filter((service) => pages[service] !== undefined);
		replace(kind, { ...before, problems: [], waitingFor: services, extra: before.extra.filter((service) => !services.includes(service)) });
		await Promise.all(
			services.map(async (service) => {
				const page = pages[service] ?? 1;
				const answer = await searchService({ ask: askStock, service, page, search }).catch((error: unknown) => {
					if (!(error instanceof StockError)) console.error("Stock search failed:", error);
					return error instanceof StockError ? error.message : "The search didn't work. Try again.";
				});
				// Someone may have searched for something else in the meantime.
				const now = get().results[kind];
				if (now?.search !== search) return;
				const { [service]: _asked, ...next } = now.next;
				const failed = typeof answer === "string";
				replace(kind, {
					...now,
					items: failed ? now.items : withoutRepeats({ items: [...now.items, ...answer.items] }),
					// The page that didn't arrive is the one to ask for again.
					next: failed ? { ...next, [service]: page } : answer.hasMore ? { ...next, [service]: page + 1 } : next,
					problems: failed ? [...now.problems, answer] : now.problems,
					waitingFor: now.waitingFor.filter((name) => name !== service),
				});
			}),
		);
	}

	return {
		kind: "video",
		query: "",
		withShareAlike: false,
		results: {},
		progress: {},
		change: (values) => set(values),
		search: async () => {
			const { kind, withShareAlike } = get();
			const query = get().query.trim();
			if (!query) return;
			await load({
				before: { search: { kind, query, withShareAlike }, items: [], next: {}, extra: EXTRA_SERVICES[kind], problems: [], waitingFor: [] },
				pages: Object.fromEntries(SERVICES[kind].map((service) => [service, 1])),
			});
		},
		loadMore: async (services) => {
			const before = get().results[get().kind];
			if (!before || before.waitingFor.length > 0) return;
			await load({ before, pages: services ? Object.fromEntries(services.map((service) => [service, 1])) : before.next });
		},
		setProgress: (id, share) =>
			set(({ progress }) => {
				const { [id]: _done, ...others } = progress;
				return { progress: share === undefined ? others : { ...others, [id]: share } };
			}),
	};
});
