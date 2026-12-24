import { commonsLicence, mayOffer, needsCredit } from "../licences";
import { type Fields, fieldsOf, httpsUrl, listOf, plainText, positive } from "../read";
import { type AskStock, StockError, type StockFile, type StockItem, type StockKind, type StockPage, type StockQuery } from "../types";

const THUMBNAIL = 330;
/** Wider pictures are taken in this size: sharp in 4K, without files of 100 MB. */
const WIDEST = 3840;
const MB = 1024 * 1024;
/** One to five tries is normal, so all of them together stay under the time people wait. */
const RETRY_MS = [800, 1600, 2400, 3200, 4000];

const PICTURES = new Set(["image/jpeg", "image/png", "image/webp"]);
const SOUNDS = new Set(["audio/mpeg", "audio/ogg", "application/ogg", "audio/wav", "audio/x-wav", "audio/flac", "audio/x-flac"]);

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Its search often says it is too busy and works a moment later. */
async function askCommons({ ask, query, pause }: { ask: AskStock; query: StockQuery; pause: typeof wait }): Promise<Fields> {
	for (let attempt = 0; ; attempt++) {
		const { status, data } = await ask(query);
		const answer = fieldsOf(data);
		if (status === 200 && !answer.error) return fieldsOf(answer.query);
		const isBusy = status === 429 || status === 503 || /busy|ratelimited|maxlag/.test(String(fieldsOf(answer.error).code));
		if (!isBusy) throw new StockError("Wikimedia Commons didn't answer. Try again in a moment.");
		if (attempt >= RETRY_MS.length) throw new StockError("Wikimedia Commons is busy right now. Try again in a moment.");
		await pause(RETRY_MS[attempt]);
	}
}

function videoFiles({ info }: { info: Fields }): StockFile[] {
	const isWebm = info.mime === "video/webm";
	const url = httpsUrl(info.url);
	const shortSide = Math.min(positive(info.width) ?? 0, positive(info.height) ?? 0);
	const copies = listOf(info.derivatives)
		.filter(({ type, transcodekey }) => String(type).startsWith("video/webm") && /^\d+p\./.test(String(transcodekey)))
		.map((copy) => ({ url: httpsUrl(copy.src), size: Math.min(positive(copy.width) ?? 0, positive(copy.height) ?? 0) }))
		.filter(({ size }) => size <= 1080)
		.sort((a, b) => b.size - a.size)
		.flatMap((copy) => (copy.url ? [{ url: copy.url }] : []));
	// The upload itself looks best, unless it is 4K or far heavier than it needs to be.
	const isLight = shortSide <= 1080 && (positive(info.size) ?? Number.POSITIVE_INFINITY) <= 150 * MB;
	const original = isWebm && url ? [{ url }] : [];
	return isLight ? [...original, ...copies] : [...copies, ...original];
}

function soundFiles({ info }: { info: Fields }): StockFile[] {
	const url = httpsUrl(info.url);
	const copies = listOf(info.derivatives)
		.filter(({ transcodekey }) => transcodekey === "mp3")
		.flatMap(({ src }) => httpsUrl(src) ?? [])
		.map((copy) => ({ url: copy }));
	return [...(url && SOUNDS.has(String(info.mime)) ? [{ url, maxBytes: 80 * MB }] : []), ...copies];
}

/** One file of Commons, or null when it can't be offered. */
export function readCommonsFile({ page, kind, withShareAlike }: { page: Fields; kind: StockKind; withShareAlike: boolean }): StockItem | null {
	const info = listOf(page.videoinfo)[0];
	const id = positive(page.pageid);
	if (!info || !id) return null;
	const about = (name: string) => fieldsOf(fieldsOf(info.extmetadata)[name]).value;

	const licence = commonsLicence({ code: about("License") });
	if (!licence || !mayOffer({ licence, withShareAlike }) || about("NonFree")) return null;
	// Marked for a trademark, an emblem or a person who may have to agree first.
	if (about("Restrictions")) return null;
	const author = (plainText({ value: about("Attribution") }) || plainText({ value: about("Artist") })).replace(/^User:\s*/i, "");
	if (!author && needsCredit(licence)) return null;
	const pageUrl = httpsUrl(info.descriptionurl);
	if (!pageUrl) return null;

	const url = httpsUrl(info.url);
	const isWide = (positive(info.width) ?? 0) > WIDEST;
	if (kind === "image" && (!url || !PICTURES.has(String(info.mime)))) return null;
	const files = kind === "video" ? videoFiles({ info }) : kind === "audio" ? soundFiles({ info }) : isWide || !url ? [] : [{ url }];
	if (files.length === 0 && kind !== "image") return null;

	return {
		id: `commons:${id}`,
		kind,
		service: "commons",
		title: plainText({ value: about("ObjectName") }) || plainText({ value: page.title }).replace(/^File:/, ""),
		author: author || "Unknown",
		licence,
		site: "Wikimedia Commons",
		pageUrl,
		pictureUrl: kind === "audio" ? null : httpsUrl(info.thumburl),
		width: positive(info.width),
		height: positive(info.height),
		seconds: positive(info.duration),
		files,
		...(kind === "image" && isWide ? { lookup: { type: "commons-files", ids: [id], width: WIDEST } as const } : {}),
	};
}

export async function searchCommons({
	ask,
	kind,
	query,
	page,
	withShareAlike,
	pause = wait,
}: {
	ask: AskStock;
	kind: StockKind;
	query: string;
	page: number;
	withShareAlike: boolean;
	pause?: typeof wait;
}): Promise<StockPage> {
	const found = await askCommons({ ask, pause, query: { type: "commons-search", kind, query, page, withShareAlike } });
	const ids = listOf(found.search).flatMap(({ pageid }) => positive(pageid) ?? []);
	if (ids.length === 0) return { items: [], hasMore: false };
	const details = await askCommons({ ask, pause, query: { type: "commons-files", ids, width: THUMBNAIL } });
	const pages = new Map(listOf(details.pages).map((file) => [file.pageid, file]));
	const items = ids.flatMap((id) => {
		const file = pages.get(id);
		return (file && readCommonsFile({ page: file, kind, withShareAlike })) ?? [];
	});
	const total = positive(fieldsOf(found.searchinfo).totalhits) ?? 0;
	return { items, hasMore: page * 20 < total };
}

/** The smaller copy of a very wide picture. */
export async function commonsPictureFiles({ ask, lookup, pause = wait }: { ask: AskStock; lookup: StockQuery; pause?: typeof wait }): Promise<StockFile[]> {
	const details = await askCommons({ ask, pause, query: lookup });
	const info = listOf(listOf(details.pages)[0]?.videoinfo)[0];
	return [info?.thumburl, info?.url].flatMap((value) => httpsUrl(value) ?? []).map((url) => ({ url }));
}
