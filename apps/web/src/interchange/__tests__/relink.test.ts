import { describe, expect, test } from "bun:test";
import { pathFromUrl, toFcp7Url, toFileUrl } from "../paths";
import { relinkMedia, type RelinkCandidate } from "../relink";
import type { ExchangeMedia } from "../types";

const media = (name: string, rest: Partial<ExchangeMedia> = {}): ExchangeMedia => ({ id: name, name, kind: "video", ...rest });
const candidate = (id: string, name: string, rest: Partial<RelinkCandidate> = {}): RelinkCandidate => ({ id, name, kind: "video", ...rest });
const match = (item: ExchangeMedia, candidates: RelinkCandidate[]) => {
	const { matched, missing } = relinkMedia({ media: [item], candidates });
	return matched[0] ? [matched[0].candidateId, matched[0].by] : missing.map(({ name }) => `missing ${name}`);
};

describe("relinking", () => {
	test("the same name and length beats the same name", () => {
		const options = [candidate("short", "a.mp4", { duration: 100_000 }), candidate("right", "A.MP4", { duration: 1_200_100 })];
		expect(match(media("a.mp4", { duration: 1_200_000 }), options)).toEqual(["right", "name and length"]);
		expect(match(media("a.mp4"), options)[1]).toBe("name");
	});

	test("the folder decides between two files with one name", () => {
		const options = [candidate("one", "C0001.MP4", { path: "shoot/cam a/C0001.MP4" }), candidate("two", "C0001.MP4", { path: "shoot/cam b/C0001.MP4" })];
		expect(match(media("C0001.MP4", { path: "E:/film/shoot/cam b/C0001.MP4" }), options)[0]).toBe("two");
	});

	test("other endings and copies match by name", () => {
		expect(match(media("beach.mov"), [candidate("x", "beach.mp4")])).toEqual(["x", "similar name"]);
		expect(match(media("beach"), [candidate("x", "beach (1).mp4")])).toEqual(["x", "similar name"]);
		expect(match(media("A001_C002"), [candidate("x", "a001 c002.mov")])).toEqual(["x", "similar name"]);
	});

	test("a picture never stands in for a video, or a song for a clip", () => {
		expect(match(media("beach.mov"), [candidate("x", "beach.png", { kind: "image" }), candidate("y", "beach.wav", { kind: "audio" })])).toEqual(["missing beach.mov"]);
		expect(match(media("talk.wav", { kind: "audio" }), [candidate("x", "talk.mp4")])).toEqual(["x", "similar name"]);
	});

	test("nothing matches nothing", () => {
		expect(match(media(".mov"), [candidate("x", ".mp4")])).toEqual(["missing .mov"]);
	});
});

describe("paths in timeline files", () => {
	test("every way editors write them", () => {
		expect(pathFromUrl("file://localhost/D%3a/My%20Clips/a%23b.mov")).toBe("D:/My Clips/a#b.mov");
		expect(pathFromUrl("file:///Volumes/Raid/h%C3%A4fen.mov")).toBe("/Volumes/Raid/häfen.mov");
		expect(pathFromUrl("file:///C:/clips/a.mov")).toBe("C:/clips/a.mov");
		expect(pathFromUrl("file://D:/clips/a.mov")).toBe("D:/clips/a.mov");
		expect(pathFromUrl("file://nas/share/a.mov")).toBe("//nas/share/a.mov");
		expect(pathFromUrl("C:\\clips\\100%.mov")).toBe("C:\\clips\\100%.mov");
		expect(pathFromUrl("file:///bad%zz%20name.mov")).toBe("/bad%zz name.mov");
	});

	test("and back", () => {
		for (const path of ["D:/My Clips/50% off #1 & more.mov", "/Volumes/Räid/a.mov"]) {
			expect(pathFromUrl(toFcp7Url(path))).toBe(path);
			expect(pathFromUrl(toFileUrl(path))).toBe(path);
		}
	});
});
