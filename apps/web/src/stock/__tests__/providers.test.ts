import { describe, expect, test } from "bun:test";
import { commonsPictureFiles, searchCommons } from "../providers/commons";
import { nasaFiles, readNasa } from "../providers/nasa";
import { readOpenverse, searchOpenverse } from "../providers/openverse";
import { plainText } from "../read";
import { withoutRepeats } from "../search";
import type { AskStock, StockAnswer, StockQuery } from "../types";

// Shortened real answers of the services.
const FLICKR = {
	id: "98d38fa7-ffb8-430b-b3af-d8a1f777e45b",
	title: "ocean",
	foreign_landing_url: "https://www.flickr.com/photos/1/2",
	url: "https://live.staticflickr.com/1/2_3_b.jpg",
	creator: "cluczkow",
	license: "by",
	license_version: "2.0",
	source: "flickr",
	thumbnail: "https://api.openverse.org/v1/images/98d38fa7-ffb8-430b-b3af-d8a1f777e45b/thumb/",
	width: 1024,
	height: 768,
	mature: false,
};

const commonsFile = ({ id, licence = "cc-by-4.0", ...info }: { id: number; licence?: string; [key: string]: unknown }) => ({
	pageid: id,
	title: `File:Ocean ${id}.webm`,
	videoinfo: [
		{
			size: 5_000_000,
			width: 1920,
			height: 1080,
			duration: 12.5,
			mime: "video/webm",
			url: `https://upload.wikimedia.org/ocean${id}.webm`,
			thumburl: `https://thumb.wikimedia.org/330px-ocean${id}.jpg`,
			descriptionurl: `https://commons.wikimedia.org/wiki/File:Ocean_${id}.webm`,
			extmetadata: { License: { value: licence }, Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Ana">Ana &amp; Co</a>' }, ObjectName: { value: `Ocean ${id}` } },
			derivatives: [
				{ src: `https://upload.wikimedia.org/ocean${id}.240p.vp9.webm`, type: 'video/webm; codecs="vp9"', transcodekey: "240p.vp9.webm", width: 426, height: 240 },
				{ src: `https://upload.wikimedia.org/ocean${id}.1080p.vp9.webm`, type: 'video/webm; codecs="vp9"', transcodekey: "1080p.vp9.webm", width: 1920, height: 1080 },
				{ src: `https://upload.wikimedia.org/ocean${id}.360p.mov`, type: "video/quicktime", transcodekey: "360p.mpeg4.mov", width: 640, height: 360 },
			],
			...info,
		},
	],
});

/** Answers in turn, and remembers what was asked. */
function stand(...answers: Array<Partial<StockAnswer>>): { ask: AskStock; asked: StockQuery[]; pauses: number[]; pause: (ms: number) => Promise<void> } {
	const asked: StockQuery[] = [];
	const pauses: number[] = [];
	return {
		asked,
		pauses,
		ask: async (query) => {
			asked.push(query);
			return { status: 200, data: null, ...answers[asked.length - 1] };
		},
		pause: async (ms) => {
			pauses.push(ms);
		},
	};
}

const BUSY = { data: { error: { code: "cirrussearch-too-busy-error" } } };

describe("openverse", () => {
	const read = (...results: unknown[]) => readOpenverse({ data: { results }, kind: "image", withShareAlike: false });

	test("an item keeps what the credit needs", () => {
		expect(read(FLICKR)[0]).toMatchObject({ title: "ocean", author: "cluczkow", site: "Flickr", pageUrl: "https://www.flickr.com/photos/1/2", licence: { name: "CC BY 2.0" }, files: [{ url: FLICKR.url }] });
		expect(readOpenverse({ data: { results: [{ ...FLICKR, source: "freesound", duration: 1500 }] }, kind: "audio", withShareAlike: false })[0].seconds).toBe(1.5);
	});

	test("anything that may not be used, or isn't understood, is left out", () => {
		const bad = [
			{ ...FLICKR, license: "by-nc" },
			{ ...FLICKR, license: "by-nd" },
			{ ...FLICKR, license: "by-sa" },
			{ ...FLICKR, creator: null },
			{ ...FLICKR, mature: true },
			{ ...FLICKR, source: "jamendo" },
			{ ...FLICKR, url: "javascript:alert(1)" },
			{ ...FLICKR, id: 7 },
			null,
			"text",
		];
		expect(read(...bad)).toEqual([]);
		expect(readOpenverse({ data: "<html>", kind: "image", withShareAlike: false })).toEqual([]);
	});

	test("the daily limit is explained", () => {
		const { ask } = stand({ status: 429 });
		expect(searchOpenverse({ ask, kind: "audio", query: "rain", page: 1, withShareAlike: false })).rejects.toThrow("few searches a day");
	});
});

describe("wikimedia commons", () => {
	const search = ({ files, kind = "video", withShareAlike = false }: { files: Array<ReturnType<typeof commonsFile>>; kind?: "video" | "image" | "audio"; withShareAlike?: boolean }) => {
		const service = stand({ data: { query: { searchinfo: { totalhits: 45 }, search: files.map(({ pageid }) => ({ pageid })) } } }, { data: { query: { pages: [...files].reverse() } } });
		return searchCommons({ ...service, kind, query: "ocean", page: 1, withShareAlike });
	};

	test("results keep the order of the search and the words of the author", async () => {
		const { items, hasMore } = await search({ files: [commonsFile({ id: 1 }), commonsFile({ id: 2, licence: "cc0" })] });
		expect(items.map(({ title }) => title)).toEqual(["Ocean 1", "Ocean 2"]);
		expect(items[0]).toMatchObject({ author: "Ana & Co", seconds: 12.5, site: "Wikimedia Commons" });
		expect(hasMore).toBe(true);
	});

	test("files that may not be used are left out", async () => {
		const files = [
			commonsFile({ id: 1, licence: "cc-by-nc-4.0" }),
			commonsFile({ id: 2, licence: "gfdl" }),
			commonsFile({ id: 3, licence: "cc-by-sa-4.0" }),
			commonsFile({ id: 4, extmetadata: { License: { value: "cc-by-4.0" } } }),
			commonsFile({ id: 5, extmetadata: { License: { value: "cc0" }, Restrictions: { value: "trademarked" } } }),
			commonsFile({ id: 6, extmetadata: undefined }),
		];
		expect((await search({ files })).items).toEqual([]);
		expect((await search({ files, withShareAlike: true })).items.map(({ licence }) => licence.name)).toEqual(["CC BY-SA 4.0"]);
	});

	test("a video is taken as uploaded unless that is needlessly heavy", async () => {
		const names = async (info: object) => (await search({ files: [commonsFile({ id: 1, ...info })] })).items[0]?.files.map(({ url }) => url.replace("https://upload.wikimedia.org/ocean1.", ""));
		expect(await names({})).toEqual(["webm", "1080p.vp9.webm", "240p.vp9.webm"]);
		expect(await names({ width: 3840, height: 2160 })).toEqual(["1080p.vp9.webm", "240p.vp9.webm", "webm"]);
		expect(await names({ size: 900_000_000 })).toEqual(["1080p.vp9.webm", "240p.vp9.webm", "webm"]);
		// An older film format the app can't read, so only its copies count.
		expect(await names({ mime: "video/ogg" })).toEqual(["1080p.vp9.webm", "240p.vp9.webm"]);
		expect(await names({ mime: "video/ogg", derivatives: [] })).toBeUndefined();
	});

	test("a very wide photo is fetched in a smaller size", async () => {
		const [photo] = (await search({ kind: "image", files: [commonsFile({ id: 1, mime: "image/jpeg", width: 9000, height: 6000 })] })).items;
		expect(photo.files).toEqual([]);
		if (!photo.lookup) throw new Error("no lookup");
		const service = stand({ data: { query: { pages: [{ videoinfo: [{ thumburl: "https://thumb.wikimedia.org/3840px-a.jpg", url: "https://upload.wikimedia.org/a.jpg" }] }] } } });
		expect((await commonsPictureFiles({ ...service, lookup: photo.lookup })).map(({ url }) => url)).toEqual(["https://thumb.wikimedia.org/3840px-a.jpg", "https://upload.wikimedia.org/a.jpg"]);
		expect(service.asked).toEqual([{ type: "commons-files", ids: [1], width: 3840 }]);
		expect((await search({ kind: "image", files: [commonsFile({ id: 1, mime: "image/svg+xml" })] })).items).toEqual([]);
	});

	test("a busy search is tried again, and given up in plain words", async () => {
		const works = stand(BUSY, { status: 429 }, { data: { query: { search: [] } } });
		expect(await searchCommons({ ...works, kind: "video", query: "ocean", page: 1, withShareAlike: false })).toEqual({ items: [], hasMore: false });
		expect(works.pauses).toEqual([800, 1600]);
		const never = stand(...Array.from({ length: 9 }, () => BUSY));
		expect(searchCommons({ ...never, kind: "video", query: "ocean", page: 1, withShareAlike: false })).rejects.toThrow("busy right now");
		expect(searchCommons({ ...stand({ status: 0 }), kind: "video", query: "ocean", page: 1, withShareAlike: false })).rejects.toThrow("didn't answer");
	});
});

describe("nasa", () => {
	const entry = (about: object) => ({
		data: [{ nasa_id: "PIA1", title: "Ocean", center: "JPL", media_type: "image", description: "The ocean from orbit.", ...about }],
		links: [
			{ href: "https://images-assets.nasa.gov/image/PIA1/PIA1~orig.jpg", rel: "canonical", render: "image", width: 9000, size: 80_000_000 },
			{ href: "https://images-assets.nasa.gov/image/PIA1/PIA1~large.jpg", rel: "alternate", render: "image", width: 1920, size: 400_000 },
			{ href: "https://images-assets.nasa.gov/image/PIA1/PIA1~thumb.jpg", rel: "preview", render: "image", width: 640, size: 40_000 },
		],
	});
	const read = (about: object) => readNasa({ data: { collection: { items: [entry(about)] } }, kind: "image" });

	test("the largest sensible picture is used", () => {
		expect(read({})[0]).toMatchObject({ author: "NASA/JPL", licence: { name: "Public domain" }, pictureUrl: "https://images-assets.nasa.gov/image/PIA1/PIA1~thumb.jpg" });
		expect(read({})[0].files.map(({ url }) => url.split("~")[1])).toEqual(["large.jpg", "thumb.jpg"]);
	});

	test("work that sounds like someone else's is left out", () => {
		for (const about of [
			{ secondary_creator: "ESA/Hubble" },
			{ photographer: "SpaceX" },
			{ description: "Image courtesy of a university." },
			{ description: "Copyright 2019 A. Person" },
			{ description: "© A. Person" },
			{ description: "Music: Universal Production Music" },
			{ description: "Credit: ESA" },
			{ nasa_id: "Shark_NatGeoSocial_1" },
			{ media_type: "video" },
		]) {
			expect(read(about)).toEqual([]);
		}
		expect(read({ secondary_creator: "NASA/JPL-Caltech", description: "Credit: NASA/JPL" })).toHaveLength(1);
	});

	test("the files of a film are listed best first, over https", () => {
		const items = ["orig.mp4", "mobile.mp4", "large.mp4", "small.srt", "thumb.jpg"].map((end) => ({ href: `http://images-assets.nasa.gov/video/A b/A b~${end}` }));
		const files = nasaFiles({ data: { collection: { items } }, kind: "video" });
		expect(files.map(({ url }) => url)).toEqual(["large", "orig", "mobile"].map((size) => `https://images-assets.nasa.gov/video/A%20b/A%20b~${size}.mp4`));
		expect(files[1].maxBytes).toBeGreaterThan(0);
	});
});

test("markup and control characters never reach a title", () => {
	expect(plainText({ value: "<style>a{}</style><b>Sea&nbsp;&#38; sky</b>\u0000\n&lt;x&gt;" })).toBe("Sea & sky <x>");
	expect(plainText({ value: "a".repeat(500) })).toHaveLength(140);
	expect(plainText({ value: 5 })).toBe("");
});

test("a work that two libraries have is shown once", () => {
	const [item] = readOpenverse({ data: { results: [FLICKR] }, kind: "image", withShareAlike: false });
	expect(withoutRepeats({ items: [item, { ...item }, { ...item, id: "other" }, { ...item, id: "third", pageUrl: "https://example.org/" }] }).map(({ id }) => id)).toEqual([item.id, "third"]);
});
