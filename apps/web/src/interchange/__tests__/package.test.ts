import { describe, expect, test } from "bun:test";
import { crc32 as nodeCrc32, deflateRawSync } from "node:zlib";
import { importTimeline } from "../import";
import { crc32 } from "../package/crc32";
import {
	PACKAGE_EXTENSION,
	readProjectPackage,
	safeFileName,
	uniqueNames,
	writeProjectPackage,
} from "../package/project-package";
import { openZip, safePath } from "../package/zip-reader";
import { createZipWriter, type ByteSink } from "../package/zip-writer";
import { fileExtension } from "../paths";
import { ExchangeError } from "../types";
import { Warnings } from "../warnings";
import { writeTimeline } from "../write";
import { RATES, sampleTimeline } from "./sample-timeline";

function memorySink({ canPatch }: { canPatch: boolean }) {
	let bytes = new Uint8Array(0);
	const sink: ByteSink = {
		write(chunk) {
			const next = new Uint8Array(bytes.length + chunk.length);
			next.set(bytes);
			next.set(chunk, bytes.length);
			bytes = next;
		},
		...(canPatch && {
			patch({ position, bytes: patch }: { position: number; bytes: Uint8Array }) {
				bytes.set(patch, position);
			},
		}),
	};
	return { sink, blob: () => new Blob([bytes]), bytes: () => bytes };
}

const noise = (length: number) => {
	const bytes = new Uint8Array(length);
	for (let index = 0; index < length; index++) bytes[index] = (index * 31 + (index >> 7)) & 0xff;
	return bytes;
};

describe("zip files", () => {
	test("checksums match zlib's, whole or in pieces", () => {
		for (const length of [0, 1, 3, 4, 5, 1000, 65_537]) {
			const data = noise(length);
			expect(crc32(data)).toBe(nodeCrc32(data));
			const middle = Math.floor(length / 3);
			expect(crc32(data.subarray(middle), crc32(data.subarray(0, middle)))).toBe(nodeCrc32(data));
		}
	});

	for (const canPatch of [true, false]) {
		for (const zip64From of [undefined, 100]) {
			test(`written and read back (${canPatch ? "seekable" : "streamed"}${zip64From ? ", ZIP64" : ""})`, async () => {
				const memory = memorySink({ canPatch });
				const zip = createZipWriter({ sink: memory.sink, zip64From });
				await zip.add({ name: "notes/häfen.txt", data: "Grüße" });
				await zip.add({ name: "media/clip.bin", data: new Blob([noise(5000)]) });
				await zip.add({ name: "empty", data: "" });
				const { size } = await zip.finish();
				expect(size).toBe(memory.bytes().length);
				const entries = await openZip(memory.blob());
				expect(entries.map(({ path, size: length }) => [path, length])).toEqual([
					["notes/häfen.txt", 7],
					["media/clip.bin", 5000],
					["empty", 0],
				]);
				expect(await entries[0].text()).toBe("Grüße");
				expect(new Uint8Array(await (await entries[1].open()).arrayBuffer())).toEqual(noise(5000));
			});
		}
	}

	test("paths that leave the zip are ignored", () => {
		for (const path of ["../a", "a/../../b", "/etc/passwd", "C:\\x", "..\\a", "a\0b", ""]) {
			expect(safePath(path)).toBeNull();
		}
		expect(safePath("./a//b\\c.txt")).toBe("a/b/c.txt");
	});

	test("cut-short and tampered files are refused", async () => {
		const memory = memorySink({ canPatch: true });
		const zip = createZipWriter({ sink: memory.sink });
		await zip.add({ name: "a.txt", data: "hello hello hello" });
		await zip.finish();
		const bytes = memory.bytes();
		for (const length of [0, 10, 40, bytes.length - 23, bytes.length - 1]) {
			await expect(openZip(new Blob([bytes.slice(0, length)]))).rejects.toBeInstanceOf(ExchangeError);
		}
		const changed = bytes.slice();
		changed[38] ^= 1;
		const [entry] = await openZip(new Blob([changed]));
		await expect(entry.text()).rejects.toBeInstanceOf(ExchangeError);
	});

	test("a compressed file that unpacks past its stated size is stopped", async () => {
		const packed = deflateRawSync(new Uint8Array(1_000_000));
		const memory = memorySink({ canPatch: true });
		const zip = createZipWriter({ sink: memory.sink });
		await zip.add({ name: "bomb", data: new Blob([packed]) });
		await zip.finish();
		const bytes = memory.bytes();
		const view = new DataView(bytes.buffer);
		const index = bytes.length - 22 - 46 - 4;
		expect(view.getUint32(index, true)).toBe(0x02014b50);
		view.setUint16(index + 10, 8, true);
		const [entry] = await openZip(new Blob([bytes]));
		await expect(entry.open()).rejects.toBeInstanceOf(ExchangeError);
		view.setUint32(index + 24, 1_000_000, true);
		const [honest] = await openZip(new Blob([bytes]));
		expect((await honest.open()).size).toBe(1_000_000);
	});
});

describe("project packages", () => {
	const project = {
		version: 31,
		metadata: { id: "p1", name: "Film", createdAt: new Date(0), updatedAt: new Date(0) },
		scenes: [{ tracks: { audio: [{ elements: [{ id: "x", buffer: { huge: true } }] }] } }],
	};
	const media = ["clip.mp4", "Clip.mp4", "a:b?.png"].map((name, index) => ({
		info: { id: `m-${index}`, name, type: "video" as const, duration: 2.5, width: 640, height: 360 },
		file: new File([noise(3000 + index)], name, { type: "video/mp4", lastModified: 1_700_000_000_000 }),
	}));

	async function pack(extra: { project?: object } = {}) {
		const memory = memorySink({ canPatch: true });
		const progress: number[] = [];
		await writeProjectPackage({
			sink: memory.sink,
			project: extra.project ?? project,
			media,
			looks: [{ type: "pack:film", name: "Film", source: "Free LUTs" }],
			onProgress: ({ doneBytes, totalBytes }) => progress.push(doneBytes / totalBytes),
		});
		return { memory, progress };
	}

	test("everything comes back", async () => {
		const { memory, progress } = await pack();
		expect(progress.at(-1)).toBe(1);
		const warnings = new Warnings();
		const contents = await readProjectPackage({ file: memory.blob(), warnings });
		expect(warnings.list()).toEqual([]);
		expect(contents.project.version).toBe(31);
		expect(JSON.stringify(contents.project)).not.toContain("huge");
		expect(contents.looks).toEqual([{ type: "pack:film", name: "Film", source: "Free LUTs" }]);
		expect(contents.media.map(({ info, file }) => [info.id, info.name, file.size, file.type])).toEqual([
			["m-0", "clip.mp4", 3000, "video/mp4"],
			["m-1", "Clip.mp4", 3001, "video/mp4"],
			["m-2", "a:b?.png", 3002, "video/mp4"],
		]);
		expect(new Uint8Array(await contents.media[1].file.arrayBuffer())).toEqual(noise(3001));
	});

	test("stopping halfway stops", async () => {
		const stop = new AbortController();
		stop.abort();
		const { sink } = memorySink({ canPatch: true });
		await expect(writeProjectPackage({ sink, project, media, signal: stop.signal })).rejects.toThrow();
	});

	const packed = async (manifest: unknown) => {
		const memory = memorySink({ canPatch: true });
		const zip = createZipWriter({ sink: memory.sink });
		await zip.add({ name: "project.json", data: typeof manifest === "string" ? manifest : JSON.stringify(manifest) });
		await zip.finish();
		return memory.blob();
	};
	const read = async (manifest: unknown) => {
		const warnings = new Warnings();
		return { ...(await readProjectPackage({ file: await packed(manifest), warnings })), warnings: warnings.list() };
	};
	const good = { kind: "as-timeline-project", version: 1, project: {}, media: [] };

	test("other zips, newer versions and damaged projects are explained", async () => {
		await expect(read("{")).rejects.toThrow(/damaged/);
		await expect(read({ hello: 1 })).rejects.toThrow(/isn't an AS: TIMELINE project/);
		await expect(read({ ...good, version: 2 })).rejects.toThrow(/newer version/);
	});

	test("media with odd ids or no file is skipped and counted", async () => {
		const item = { id: "ok", name: "a.mp4", type: "video", path: "media/a.mp4" };
		const { media: found, warnings } = await read({ ...good, media: [item, { ...item, id: "../../x" }, 5] });
		expect(found).toEqual([]);
		expect(warnings).toEqual(["3 files were missing from the package."]);
	});

	test("file names are safe on every system and never collide", () => {
		expect(safeFileName('a<b>:"/\\|?*.mp4')).toBe("a_b________.mp4");
		expect(safeFileName("CON.txt")).toBe("_CON.txt");
		expect(safeFileName("..")).toBe("file");
		expect(safeFileName(`${"long ".repeat(40)}.${PACKAGE_EXTENSION}`)).toEndWith(".astimeline");
		expect(fileExtension(`Film.${PACKAGE_EXTENSION}`)).toBe(PACKAGE_EXTENSION);
		expect(uniqueNames(["a.mp4", "A.MP4", "a.mp4"])).toEqual(["a.mp4", "A (2).mp4", "a (3).mp4"]);
	});
});

test("an .otioz brings its media along", async () => {
	const memory = memorySink({ canPatch: true });
	const zip = createZipWriter({ sink: memory.sink });
	await zip.add({ name: "version.txt", data: "1.0.0" });
	await zip.add({
		name: "content.otio",
		data: writeTimeline({ format: "otio", timeline: sampleTimeline(RATES[1].rate), warnings: new Warnings() }),
	});
	await zip.add({ name: "media/song.wav", data: "RIFF" });
	await zip.finish();
	const result = await importTimeline({ files: [new File([memory.blob()], "film.otioz")] });
	expect(result.format).toBe("otio");
	// Bun gives files cut from one blob the same name; e2e-interchange checks names.
	expect(result.mediaFiles.map(({ size }) => size)).toEqual([4]);
});
