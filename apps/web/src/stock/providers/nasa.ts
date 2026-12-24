import { NASA_LICENCE } from "../licences";
import { type Fields, fieldsOf, httpsUrl, listOf, plainText, positive } from "../read";
import { type AskStock, StockError, type StockFile, type StockItem, type StockPage } from "../types";

const MB = 1024 * 1024;
const WIDEST = 4096;

// NASA's library also shows work that belongs to others. It says so in words
// only, so anything that sounds like it is left out rather than guessed at.
const OWNED = /©|\(c\)|copyright|all rights reserved|used (?:with|by) permission|universal production music|killer tracks/i;
const OTHERS =
	/courtesy|getty|reuters|associated press|\bap photo\b|national geographic|imax|disney|spacex|boeing|lockheed|northrop|blue origin|virgin|rocket lab|axiom|sierra (?:space|nevada)|\besa\b|\beso\b|\bjaxa\b|\bcsa\b|\basi\b|\bdlr\b|\bcnes\b|roscosmos|universit|institut|college|observatory|museum|whoi|gmbh|\binc\b|\bllc\b/i;

/** Made with a partner who keeps the rights, even when only the title or the file name says so. */
const PARTNER = /nat[\s_-]?geo|national geographic|getty|disney|imax\b|pixar|marvel studios/i;

export function isNasasOwn({ data }: { data: Fields }): boolean {
	const credits = [data.photographer, data.secondary_creator, data.copyright].filter((credit) => typeof credit === "string").join(" ");
	const words = [data.title, data.description, data.description_508].filter((text) => typeof text === "string").join(" ");
	if (PARTNER.test(`${words} ${data.nasa_id}`)) return false;
	return !data.copyright && !OWNED.test(credits) && !OTHERS.test(credits) && !OWNED.test(words) && !/courtesy(?! of nasa)|credits?:(?!\s*nasa)/i.test(words);
}

/** The best picture that isn't needlessly large. Links without a size are taken only when nothing else is there. */
function pictureFiles({ links }: { links: Fields[] }): StockFile[] {
	return links
		.filter(({ render, href }) => render === "image" && /\.(?:jpe?g|png|webp)$/i.test(String(href)))
		.map(({ href, width, size }) => ({ url: httpsUrl(href), width: positive(width) ?? 0, bytes: positive(size) ?? 0 }))
		.filter(({ width, bytes }) => width <= WIDEST && bytes <= 40 * MB)
		.sort((a, b) => b.width - a.width)
		.flatMap(({ url }) => (url ? [{ url }] : []));
}

export function readNasa({ data, kind }: { data: unknown; kind: "image" | "video" }): StockItem[] {
	return listOf(fieldsOf(fieldsOf(data).collection).items).flatMap((entry): StockItem[] => {
		const about = listOf(entry.data)[0];
		if (!about || about.media_type !== kind || typeof about.nasa_id !== "string" || !isNasasOwn({ data: about })) return [];
		const links = listOf(entry.links);
		const preview = links.find(({ rel }) => rel === "preview") ?? links.find(({ render }) => render === "image");
		const files = kind === "image" ? pictureFiles({ links }) : [];
		const largest = Math.max(0, ...links.map(({ width }) => positive(width) ?? 0));
		const center = plainText({ value: about.center, maxLength: 12 });
		return [
			{
				id: `nasa:${about.nasa_id}`,
				kind,
				service: "nasa",
				title: plainText({ value: about.title }) || about.nasa_id,
				author: center ? `NASA/${center}` : "NASA",
				licence: NASA_LICENCE,
				site: "NASA",
				pageUrl: `https://images.nasa.gov/details/${encodeURIComponent(about.nasa_id)}`,
				pictureUrl: httpsUrl(preview?.href),
				width: kind === "image" && largest > 0 ? largest : undefined,
				files,
				...(files.length === 0 ? { lookup: { type: "nasa-files", id: about.nasa_id } as const } : {}),
			},
		];
	});
}

export async function searchNasa({ ask, kind, query, page }: { ask: AskStock; kind: "image" | "video"; query: string; page: number }): Promise<StockPage> {
	const { status, data } = await ask({ type: "nasa-search", kind, query, page });
	if (status !== 200) throw new StockError("NASA's library didn't answer. Try again in a moment.");
	const links = listOf(fieldsOf(fieldsOf(data).collection).links);
	return { items: readNasa({ data, kind }), hasMore: links.some(({ rel }) => rel === "next") };
}

/** "large" is what TV uses. The original can be many gigabytes, so it only counts when it is reasonable. */
const VIDEO_SIZES = ["large", "orig", "medium", "small", "mobile"];
const PICTURE_SIZES = ["large", "orig", "medium", "small"];

export function nasaFiles({ data, kind }: { data: unknown; kind: "image" | "video" }): StockFile[] {
	const ending = kind === "video" ? /\.mp4$/i : /\.(?:jpe?g|png|webp)$/i;
	const addresses = listOf(fieldsOf(fieldsOf(data).collection).items).flatMap(({ href }) => httpsUrl(href) ?? []);
	return (kind === "video" ? VIDEO_SIZES : PICTURE_SIZES).flatMap((size) =>
		addresses
			.filter((url) => ending.test(url) && url.replace(ending, "").endsWith(`~${size}`))
			.map((url) => ({ url, ...(size === "orig" ? { maxBytes: (kind === "video" ? 250 : 60) * MB } : {}) })),
	);
}
