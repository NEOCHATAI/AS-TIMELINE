import type { MediaCredit } from "@/services/storage/types";
import { fieldsOf, httpsUrl, plainText } from "./read";
import type { StockItem } from "./types";

export function creditFor({ item }: { item: StockItem }): MediaCredit {
	const { title, author, licence, pageUrl, site } = item;
	return { title, author, licence: licence.name, licenceUrl: licence.url, sourceUrl: pageUrl, site };
}

/** A credit from a project file someone else made. Damaged ones are dropped. */
export function readCredit({ value }: { value: unknown }): MediaCredit | undefined {
	const fields = fieldsOf(value);
	const [title, author, licence, site] = [fields.title, fields.author, fields.licence, fields.site].map((text) => plainText({ value: text }));
	const sourceUrl = httpsUrl(fields.sourceUrl);
	if (!title || !author || !licence || !site || !sourceUrl) return undefined;
	return { title, author, licence, site, sourceUrl, licenceUrl: httpsUrl(fields.licenceUrl) ?? undefined };
}

/** One work: what it is, who made it, where it is and under which licence. */
function creditLine({ title, author, licence, licenceUrl, sourceUrl, site }: MediaCredit): string {
	return `“${title}” by ${author} (${site}), ${licence}\n${[sourceUrl, licenceUrl].filter(Boolean).join("\n")}`;
}

/**
 * Text for a video description. Attribution licences ask for the title, the
 * author, the source, the licence, and a word about changes.
 */
export function creditsText({ credits }: { credits: readonly MediaCredit[] }): string {
	const unique = [...new Map(credits.map((credit) => [credit.sourceUrl, credit])).values()];
	if (unique.length === 0) return "";
	return ["Media in this video", ...unique.map(creditLine), "Edited to fit this video."].join("\n\n");
}

/** Credits of everything on the timelines, in the order it was added to the project. */
export function usedCredits({
	scenes,
	assets,
}: {
	scenes: ReadonlyArray<{ tracks: { main: ClipList; overlay: readonly ClipList[]; audio: readonly ClipList[] } }>;
	assets: ReadonlyArray<{ id: string; credit?: MediaCredit }>;
}): MediaCredit[] {
	const used = new Set(
		scenes.flatMap(({ tracks }) =>
			[tracks.main, ...tracks.overlay, ...tracks.audio].flatMap(({ elements }) => elements.flatMap((element) => ("mediaId" in element ? [element.mediaId] : []))),
		),
	);
	return assets.flatMap(({ id, credit }) => (credit && used.has(id) ? [credit] : []));
}

interface ClipList {
	elements: readonly object[];
}
