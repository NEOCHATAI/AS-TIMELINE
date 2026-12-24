import { describe, expect, test } from "bun:test";
import type { MediaCredit } from "@/services/storage/types";
import { creditsText, readCredit, usedCredits } from "../credits";
import { stockFileName } from "../file-name";

const wave: MediaCredit = {
	title: "Ocean wave",
	author: "Ana Lima",
	licence: "CC BY 4.0",
	licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
	sourceUrl: "https://commons.wikimedia.org/wiki/File:Ocean_wave.webm",
	site: "Wikimedia Commons",
};
const surf: MediaCredit = { title: "Surf", author: "NASA/JPL", licence: "Public domain", sourceUrl: "https://images.nasa.gov/details/surf", site: "NASA" };

describe("credits", () => {
	test("the text names title, author, source, licence and changes, each work once", () => {
		expect(creditsText({ credits: [wave, surf, { ...wave }] })).toBe(
			[
				"Media in this video",
				"“Ocean wave” by Ana Lima (Wikimedia Commons), CC BY 4.0\nhttps://commons.wikimedia.org/wiki/File:Ocean_wave.webm\nhttps://creativecommons.org/licenses/by/4.0/",
				"“Surf” by NASA/JPL (NASA), Public domain\nhttps://images.nasa.gov/details/surf",
				"Edited to fit this video.",
			].join("\n\n"),
		);
		expect(creditsText({ credits: [] })).toBe("");
	});

	test("only media on a timeline is credited, from every scene and track", () => {
		const track = (...mediaIds: string[]) => ({ elements: mediaIds.map((mediaId) => ({ mediaId })) });
		const scenes = [
			{ tracks: { main: track("own"), overlay: [track("wave")], audio: [] } },
			{ tracks: { main: { elements: [{ content: "text" }] }, overlay: [], audio: [track("surf", "wave")] } },
		];
		const assets = [{ id: "own" }, { id: "surf", credit: surf }, { id: "unused", credit: { ...surf, title: "Unused" } }, { id: "wave", credit: wave }];
		expect(usedCredits({ scenes, assets })).toEqual([surf, wave]);
	});

	test("a credit in a project file is checked", () => {
		expect(readCredit({ value: wave })).toEqual(wave);
		expect(readCredit({ value: undefined })).toBeUndefined();
		expect(readCredit({ value: { ...wave, sourceUrl: "javascript:alert(1)" } })).toBeUndefined();
		expect(readCredit({ value: { ...wave, author: 5 } })).toBeUndefined();
		expect(readCredit({ value: { ...wave, title: "<b>Ocean</b>\nwave", licenceUrl: "file:///c" } })).toEqual({ ...wave, title: "Ocean wave", licenceUrl: undefined });
	});

	test("a title becomes a safe file name with the ending of what arrived", () => {
		expect(stockFileName({ title: "Ocean: a/b?.ogv", mimeType: "video/webm" })).toBe("Ocean a b.webm");
		expect(stockFileName({ title: "surf.wav", mimeType: "audio/mpeg" })).toBe("surf.mp3");
		expect(stockFileName({ title: "...", mimeType: "image/jpeg" })).toBe("Stock media.jpg");
		expect(stockFileName({ title: "a".repeat(300), mimeType: "image/png" })).toHaveLength(84);
	});
});
