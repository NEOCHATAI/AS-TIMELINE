import { mayOffer, openverseLicence } from "../licences";
import { fieldsOf, httpsUrl, listOf, plainText, positive } from "../read";
import { type AskStock, StockError, type StockItem, type StockPage } from "../types";

const SITES: Record<string, string> = { flickr: "Flickr", freesound: "Freesound", wikimedia_audio: "Wikimedia Commons" };

export function readOpenverse({ data, kind, withShareAlike }: { data: unknown; kind: "image" | "audio"; withShareAlike: boolean }): StockItem[] {
	return listOf(fieldsOf(data).results).flatMap((result): StockItem[] => {
		const licence = openverseLicence({ code: result.license, version: result.license_version });
		const site = typeof result.source === "string" ? SITES[result.source] : undefined;
		const url = httpsUrl(result.url);
		const pageUrl = httpsUrl(result.foreign_landing_url);
		const author = plainText({ value: result.creator });
		if (!licence || !mayOffer({ licence, withShareAlike }) || !site || !url || !pageUrl || typeof result.id !== "string") return [];
		if (result.mature === true || !author) return [];
		const milliseconds = positive(result.duration);
		return [
			{
				id: `openverse:${result.id}`,
				kind,
				service: "openverse",
				title: plainText({ value: result.title }) || "Untitled",
				author,
				licence,
				site,
				pageUrl,
				pictureUrl: kind === "image" ? httpsUrl(result.thumbnail) : null,
				width: positive(result.width),
				height: positive(result.height),
				seconds: milliseconds && milliseconds / 1000,
				files: [{ url }],
			},
		];
	});
}

export async function searchOpenverse({
	ask,
	kind,
	query,
	page,
	withShareAlike,
}: {
	ask: AskStock;
	kind: "image" | "audio";
	query: string;
	page: number;
	withShareAlike: boolean;
}): Promise<StockPage> {
	const { status, data } = await ask({ type: "openverse", kind, query, page, withShareAlike });
	// Ten searches a day is what it gives to people without an account.
	if (status === 429) throw new StockError("Openverse allows only a few searches a day. Try again tomorrow.");
	if (status !== 200) throw new StockError("Openverse didn't answer. Try again in a moment.");
	const pages = positive(fieldsOf(data).page_count) ?? 0;
	return { items: readOpenverse({ data, kind, withShareAlike }), hasMore: page < pages };
}
