// Fast checks of the shell's safety rules. Run with: npm test

import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { after, test } from "node:test";
import { tools } from "../agent/manifest.mjs";
import { createEditorSlot } from "../src/agent-host.mjs";
import { checkExportPath, checkImportPath, checkTimelinePath } from "../src/media-paths.mjs";
import { mayRequest, mayUse } from "../src/permissions.mjs";
import { createStock } from "../src/stock.mjs";
import { FILE_HOSTS, isFileUrl, isSearchUrl, MAX_MEDIA_BYTES, mediaType, searchUrl, STOCK_CLIENT } from "../src/stock-rules.mjs";
import { validate } from "../src/validate.mjs";
import { inlineScriptHashes, isAllowedRemote, resolveInside, segmentDataFallback } from "../src/web-protocol.mjs";

const dir = mkdtempSync(path.join(os.tmpdir(), "as-timeline-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("every advertised tool has an implementation, and no extras", () => {
	const read = (file, from) => {
		const source = readFileSync(new URL(`../../apps/web/src/agent/${file}`, import.meta.url), "utf8");
		return [...source.slice(source.indexOf(from)).matchAll(/^\t([a-z_]+): handler/gm)].map((match) => match[1]);
	};
	const implemented = [
		...read("tools.ts", "export const agentHandlers"),
		...read("studio-tools.ts", "export const studioHandlers"),
		...read("motion-tools.ts", "export const motionHandlers"),
		...read("library-tools.ts", "export const libraryHandlers"),
		...read("assist-tools.ts", "export const assistHandlers"),
		...read("range-tools.ts", "export const rangeHandlers"),
		...read("script-tools.ts", "export const scriptHandlers"),
		...read("editing-tools.ts", "export const editingHandlers"),
		...read("compositing-tools.ts", "export const compositingHandlers"),
		...read("color-tools.ts", "export const colorHandlers"),
	];
	// These the shell answers itself.
	assert.deepEqual([...implemented, "look_at_app", "get_workflow", "wait_for_message", "say"].sort(), tools.map((tool) => tool.name).sort());
});

test("arguments are checked against the schema", () => {
	const schema = tools.find((tool) => tool.name === "add_captions").inputSchema;
	validate(schema, { cues: [{ start: 0, end: 1, text: "ok" }] });
	assert.throws(() => validate(schema, {}), /missing "cues"/);
	assert.throws(() => validate(schema, { cues: [] }), /at least 1/);
	assert.throws(() => validate(schema, { cues: [{ start: -1, end: 1, text: "x" }] }), /at least 0/);
	assert.throws(() => validate(schema, { cues: [{ start: 0, end: 1, text: "" }] }), /not be empty/);
	assert.throws(() => validate(schema, { cues: [{ start: Number.NaN, end: 1, text: "x" }] }), /number/);
	assert.throws(() => validate(schema, JSON.parse('{"cues":[{"start":0,"end":1,"text":"x"}],"__proto__":1}')), /unknown property/);
});

test("only existing local media files can be imported", () => {
	const video = path.join(dir, "a.MP4");
	writeFileSync(video, "x");
	assert.equal(checkImportPath(video).mimeType, "video/mp4");
	const secret = path.join(dir, "passwords.txt");
	writeFileSync(secret, "x");
	assert.throws(() => checkImportPath(secret), /supported media/);
	assert.throws(() => checkImportPath("a.mp4"), /absolute/);
	assert.throws(() => checkImportPath("\\\\evil\\share\\a.mp4"), /Network/);
	assert.throws(() => checkImportPath("//evil/share/a.mp4"), /Network/);
	assert.throws(() => checkImportPath(path.join(dir, "missing.mp4")), /not found/);
	assert.throws(() => checkExportPath(path.join(dir, "tool.bat:a.mp4")), /after the drive/);
});

test("exports can only create video files, and never overwrite by accident", () => {
	const target = path.join(dir, "out.webm");
	assert.equal(checkExportPath(target).format, "webm");
	writeFileSync(target, "x");
	assert.throws(() => checkExportPath(target), /already exists/);
	assert.equal(checkExportPath(target, { overwrite: true }).path, target);
	assert.throws(() => checkExportPath(path.join(dir, "run.bat")), /must end in/);
	assert.throws(() => checkExportPath(path.join(dir, "nowhere", "a.mp4")), /does not exist/);
});

test("timelines are only written as timeline files, and looks can be brought in", () => {
	assert.equal(checkTimelinePath(path.join(dir, "cut.xml")).format, "fcp7xml");
	assert.throws(() => checkTimelinePath(path.join(dir, "run.bat")), /must end in/);
	const taken = path.join(dir, "cut.edl");
	writeFileSync(taken, "x");
	assert.throws(() => checkTimelinePath(taken), /already exists/);
	const lut = path.join(dir, "Warm.CUBE");
	writeFileSync(lut, "x");
	assert.equal(checkImportPath(lut).mimeType, "");
});

test("the app protocol cannot read outside the web bundle", () => {
	const root = path.join(dir, "web");
	assert.equal(resolveInside(root, "/editor/"), path.join(root, "editor", "index.html"));
	for (const attack of ["/../secret", "/%2e%2e/secret", "/..%5c..%5csecret", "/a/%2e%2e/%2e%2e/secret", "/%00"]) {
		assert.equal(resolveInside(root, attack), null, attack);
	}
});

test("Next prefetch file names map to the exported layout", () => {
	assert.equal(
		segmentDataFallback(path.join("web", "editor", "__next.editor.__PAGE__.txt")),
		path.join("web", "editor", "__next.editor", "__PAGE__.txt"),
	);
	assert.equal(segmentDataFallback(path.join("web", "index.txt")), null);
});

test("only fonts and the speech model may be fetched from the internet", () => {
	assert.ok(isAllowedRemote("https://fonts.googleapis.com/css2?family=Inter"));
	assert.ok(isAllowedRemote("https://cas-bridge.xethub.hf.co/file"));
	for (const url of [
		"http://huggingface.co/model",
		"https://huggingface.co.evil.example/model",
		"https://evilhf.co/x",
		"https://cdn.databuddy.cc/databuddy.js",
		"https://cdn.jsdelivr.net/npm/x",
	]) {
		assert.ok(!isAllowedRemote(url), url);
	}
});

test("the page may use the microphone, never the camera or the screen", () => {
	const page = { requestingUrl: "astimeline://app/editor/1", isMainFrame: true };
	assert.ok(mayRequest("media", { ...page, mediaTypes: ["audio"] }));
	assert.ok(mayRequest("fullscreen", page));
	for (const [permission, details] of [
		["media", { ...page, mediaTypes: ["video"] }],
		["media", { ...page, mediaTypes: ["audio", "video"] }],
		["media", { ...page, mediaTypes: [] }],
		["media", page],
		["media", undefined],
		["media", { ...page, mediaTypes: ["audio"], isMainFrame: false }],
		["media", { ...page, mediaTypes: ["audio"], requestingUrl: "https://evil.example/astimeline://app/" }],
		["media", { ...page, mediaTypes: ["audio"], requestingUrl: "astimeline://app.evil.example/" }],
		["display-capture", { ...page, mediaTypes: ["audio"] }],
		["geolocation", page],
	]) {
		assert.ok(!mayRequest(permission, details), JSON.stringify([permission, details]));
	}
	assert.ok(mayUse("media", "astimeline://app/", { mediaType: "audio" }));
	assert.ok(mayUse("media", "astimeline://app", { mediaType: "audio" }));
	assert.ok(!mayUse("media", "astimeline://app/", { mediaType: "video" }));
	assert.ok(!mayUse("media", "astimeline://app/", { mediaType: "unknown" }));
	assert.ok(!mayUse("media", "https://evil.example", { mediaType: "audio" }));
	assert.ok(!mayUse("display-capture", "astimeline://app/", {}));
});

test("stock files come from a short list of exact addresses", () => {
	assert.ok(isFileUrl("https://upload.wikimedia.org/wikipedia/commons/a/ab/Ocean.webm?utm_source=x"));
	assert.ok(isFileUrl("https://live.staticflickr.com/1/2_3_b.jpg"));
	assert.ok(isFileUrl("https://api.openverse.org/v1/images/98d38fa7-ffb8-430b-b3af-d8a1f777e45b/thumb/"));
	for (const url of [
		"http://upload.wikimedia.org/a.webm",
		"https://upload.wikimedia.org.evil.example/a.webm",
		"https://evil.example/upload.wikimedia.org/a.webm",
		"https://sub.upload.wikimedia.org/a.webm",
		"https://user:secret@upload.wikimedia.org/a.webm",
		"https://upload.wikimedia.org:8443/a.webm",
		"https://api.openverse.org/v1/images/",
		"https://127.0.0.1/a.webm",
		"file:///C:/Windows/win.ini",
		"astimeline://app/a.webm",
		"not an address",
		`https://upload.wikimedia.org/${"a".repeat(5000)}`,
		null,
		undefined,
	]) {
		assert.ok(!isFileUrl(url), String(url).slice(0, 80));
	}
	assert.ok(!isSearchUrl("https://upload.wikimedia.org/a.json"));
	// Stock media never goes through the page, so its rules stay as they were.
	for (const host of FILE_HOSTS) assert.ok(!isAllowedRemote(`https://${host}/a`), host);
});

test("a stock search only sends words, to an address built here", () => {
	const url = new URL(searchUrl({ type: "openverse", kind: "audio", query: "  ocean & waves?page=9 ", page: 2 }));
	assert.equal(url.origin + url.pathname, "https://api.openverse.org/v1/audio/");
	assert.equal(url.searchParams.get("q"), "ocean & waves?page=9");
	assert.equal(url.searchParams.get("license"), "cc0,pdm,by");
	assert.equal(url.searchParams.get("page"), "2");
	const commons = new URL(searchUrl({ type: "commons-search", kind: "video", query: "ocean", page: 3 }));
	assert.equal(commons.searchParams.get("srsearch"), "ocean filetype:video haslicense:unrestricted|attribution");
	assert.equal(commons.searchParams.get("sroffset"), "40");
	assert.match(searchUrl({ type: "commons-search", kind: "image", query: "ocean", page: 1, withShareAlike: true }), /attribution-same-license/);
	assert.equal(searchUrl({ type: "nasa-files", id: "a/../b c" }), "https://images-api.nasa.gov/asset/a%2F..%2Fb%20c");
	for (const request of [
		undefined,
		{},
		{ type: "constructor" },
		{ type: "openverse", kind: "video", query: "ocean", page: 1 },
		{ type: "openverse", kind: "toString", query: "ocean", page: 1 },
		{ type: "openverse", kind: "image", query: " ", page: 1 },
		{ type: "openverse", kind: "image", query: "a".repeat(121), page: 1 },
		{ type: "openverse", kind: "image", query: "ocean", page: 0 },
		{ type: "openverse", kind: "image", query: "ocean", page: "1&q=x" },
		{ type: "commons-files", ids: [], width: 330 },
		{ type: "commons-files", ids: ["1|2"], width: 330 },
		{ type: "commons-files", ids: [1], width: 5000 },
		{ type: "nasa-files", id: ".." },
	]) {
		assert.throws(() => searchUrl(request), Error, JSON.stringify(request));
	}
});

test("a stock file must be the kind of media that was asked for", () => {
	assert.equal(mediaType("video", "video/webm; codecs=vp9"), "video/webm");
	assert.equal(mediaType("audio", "application/ogg"), "audio/ogg");
	for (const [kind, type] of [["image", "image/svg+xml"], ["image", "text/html"], ["video", "application/ogg"], ["video", "image/png"], ["audio", ""], ["audio", undefined], ["constructor", "x"]]) {
		assert.equal(mediaType(kind, type), null, `${kind} ${type}`);
	}
});

/** Stands in for Electron's net.request. Each address answers with a step from `site`. */
function fakeNetwork(site) {
	const asked = [];
	const request = ({ url, ...options }) => {
		const call = new EventEmitter();
		let isAborted = false;
		const headers = {};
		const answer = (address) => {
			asked.push({ url: address, headers, options });
			const step = site[address];
			if (!step) return call.emit("error", new Error("no such site"));
			if (step.redirect) {
				let isFollowed = false;
				call.followRedirect = () => {
					isFollowed = true;
				};
				call.emit("redirect", 302, "GET", step.redirect, {});
				if (isFollowed && !isAborted) setImmediate(() => answer(step.redirect));
				return;
			}
			const response = step.body instanceof Readable ? step.body : Readable.from([Buffer.from(step.body ?? "")]);
			call.response = response;
			call.emit("response", Object.assign(response, { statusCode: step.status ?? 200, headers: step.headers ?? {} }));
		};
		call.setHeader = (name, value) => {
			headers[name] = value;
		};
		call.abort = () => {
			isAborted = true;
			call.response?.destroy();
		};
		call.end = () => setImmediate(() => answer(url));
		return call;
	};
	return { request, asked };
}

function stockWith(site) {
	const folder = path.join(dir, "stock");
	const importTokens = new Map();
	const progress = [];
	const network = fakeNetwork(site);
	const stock = createStock({ request: network.request, folder, importTokens, sendProgress: (step) => progress.push(step) });
	return { stock, folder, importTokens, progress, asked: network.asked };
}

const OCEAN = "https://upload.wikimedia.org/ocean.webm";
const webm = { headers: { "content-type": "video/webm", "content-length": "5" }, body: "bytes" };

test("a stock file waits on disk until the editor has it", async () => {
	mkdirSync(path.join(dir, "stock"), { recursive: true });
	writeFileSync(path.join(dir, "stock", "left-over"), "x");
	const { stock, folder, importTokens, progress, asked } = stockWith({ [OCEAN]: webm });
	assert.ok(!existsSync(folder), "files of an earlier run are cleared");

	const file = await stock.download({ id: "commons:1", url: OCEAN, kind: "video" });
	assert.equal(file.ok, true);
	assert.equal(file.url, `astimeline://app/__import/${file.token}`);
	assert.deepEqual([file.mimeType, file.bytes], ["video/webm", 5]);
	assert.equal(readFileSync(importTokens.get(file.token).path, "utf8"), "bytes");
	assert.deepEqual(progress[0], { id: "commons:1", received: 5, total: 5 });
	assert.equal(asked[0].headers["User-Agent"], STOCK_CLIENT);
	assert.equal(asked[0].options.credentials, "omit");
	assert.equal(asked[0].options.method, "GET");

	await stock.release("someone-elses-token");
	assert.equal(importTokens.size, 1);
	await stock.release(file.token);
	assert.equal(importTokens.size, 0);
	assert.deepEqual(readdirSync(folder), []);
});

test("a stock file can't come from elsewhere, be something else or be too big", async () => {
	const evil = "https://evil.example/ocean.webm";
	const moved = "https://upload.wikimedia.org/moved.webm";
	const site = {
		[OCEAN]: { redirect: evil },
		[moved]: { redirect: "https://thumb.wikimedia.org/ok.webm" },
		"https://thumb.wikimedia.org/ok.webm": webm,
		[evil]: webm,
		"https://upload.wikimedia.org/page.webm": { headers: { "content-type": "text/html" }, body: "<script>" },
		"https://upload.wikimedia.org/huge.webm": { headers: { "content-type": "video/webm", "content-length": String(MAX_MEDIA_BYTES + 1) }, body: "x" },
		"https://upload.wikimedia.org/liar.webm": { headers: { "content-type": "video/webm" }, body: "more than ten bytes" },
		"https://upload.wikimedia.org/cut.webm": { headers: { "content-type": "video/webm", "content-length": "99" }, body: "short" },
		"https://upload.wikimedia.org/gone.webm": { status: 404, headers: { "content-type": "video/webm" } },
	};
	const { stock, folder, importTokens, asked } = stockWith(site);
	const get = async (url, rest) => {
		const result = await stock.download({ id: "a", url, kind: "video", ...rest });
		return result.ok ? "ok" : result.reason;
	};
	assert.equal(await get(OCEAN), "not-allowed");
	assert.equal(await get(evil), "not-allowed");
	assert.ok(asked.every(({ url }) => url !== evil), "the other site is never contacted");
	assert.equal(await get(moved), "ok");
	assert.equal(await get("https://upload.wikimedia.org/page.webm"), "wrong-type");
	assert.equal(await get("https://upload.wikimedia.org/huge.webm"), "too-big");
	assert.equal(await get("https://upload.wikimedia.org/liar.webm", { maxBytes: 10 }), "too-big");
	assert.equal(await get("https://upload.wikimedia.org/cut.webm"), "failed");
	assert.equal(await get("https://upload.wikimedia.org/gone.webm"), "not-found");
	assert.equal(await get("https://upload.wikimedia.org/unknown.webm"), "offline");
	assert.equal(importTokens.size, 1);
	assert.equal(readdirSync(folder).length, 1, "nothing is left of the failed ones");
});

test("a stock download can be stopped", async () => {
	const endless = new Readable({ read() {} });
	endless.push(Buffer.from("start"));
	const { stock, folder, importTokens } = stockWith({ [OCEAN]: { headers: { "content-type": "video/webm" }, body: endless } });
	const running = stock.download({ id: "a", url: OCEAN, kind: "video" });
	setTimeout(() => stock.cancel("a"), 30);
	assert.deepEqual(await running, { ok: false, reason: "cancelled" });
	assert.equal(importTokens.size, 0);
	assert.deepEqual(readdirSync(folder), []);
});

test("a stock search gives data, or says that it didn't work", async () => {
	const query = { type: "nasa-search", kind: "image", query: "ocean", page: 1 };
	const working = stockWith({ [searchUrl(query)]: { headers: { "content-type": "application/json" }, body: '{"collection":{}}' } });
	assert.deepEqual(await working.stock.search(query), { status: 200, data: { collection: {} } });
	const page = stockWith({ [searchUrl(query)]: { status: 429, headers: { "content-type": "text/html" }, body: "slow down" } });
	assert.deepEqual(await page.stock.search(query), { status: 429, data: null });
	assert.deepEqual(await stockWith({}).stock.search(query), { status: 0, data: null, reason: "offline" });
	assert.equal(await stockWith({}).stock.picture("https://evil.example/a.jpg"), null);
});

test("inline scripts are allowed by hash, external ones are not hashed", () => {
	const hashes = inlineScriptHashes('<script>a()</script><script src="x.js"></script><script></script>');
	assert.equal(hashes.length, 1);
	assert.match(hashes[0], /^'sha256-/);
});

test("a request that waited too long is refused, never run later", async () => {
	const slot = createEditorSlot(30);
	const release = await slot.acquire("export_video");
	await assert.rejects(slot.acquire("add_text"), /busy with export_video; add_text was not run/);
	release();
	(await slot.acquire("undo"))();
	assert.equal(slot.busyWith, null);
});

test("queued requests run in order and can be dropped", async () => {
	const slot = createEditorSlot(1000);
	const first = await slot.acquire("a");
	const second = slot.acquire("b");
	const third = slot.acquire("c");
	const dropped = assert.rejects(third, /off/);
	first();
	const releaseSecond = await second;
	assert.equal(slot.busyWith, "b");
	const fourth = slot.acquire("d");
	slot.drop(new Error("off"));
	await Promise.all([dropped, assert.rejects(fourth, /off/)]);
	releaseSecond();
	assert.equal(slot.busyWith, null);
});
