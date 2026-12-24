// Recording a voice, free stock media, templates and formulas in the real app,
// by hand and through the agent tools. The microphone is Chromium's stand-in
// and the media libraries are answered here. No name of a site leads anywhere in
// this run, so a question that slips past the answers fails instead of going out.
//
//   node test/e2e-library.mjs --packaged "<path to exe>"

import assert from "node:assert/strict";
import path from "node:path";
import { ffmpeg, start } from "./harness.mjs";

const { app, callTool, step, frame, finish, shot, fixtures, window, problems } = await start("library", {
	switches: ["--use-fake-device-for-media-stream", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"],
});
const at = (name) => path.join(fixtures, name);
const near = (actual, expected, by, what) => assert.ok(Math.abs(actual - expected) <= by, `${what}: ${actual}, expected ${expected} (within ${by})`);
const timeline = () => callTool("get_timeline");
const allClips = async () => (await timeline()).tracks.flatMap((track) => track.clips);
const clear = async () => {
	const ids = (await allClips()).map(({ id }) => id);
	if (ids.length > 0) await callTool("delete_clips", { elementIds: ids });
};
const panel = (label) => window.getByRole("tablist", { name: "Library" }).getByRole("tab", { name: label, exact: true }).click();
const until = async (what, look, seconds = 15) => {
	for (let i = 0; i < seconds * 5; i++) {
		const found = await look();
		if (found) return found;
		await window.waitForTimeout(200);
	}
	throw new Error(`Waited ${seconds} s for ${what}.`);
};

const film = (name, colour, length, size = "640x360") => ffmpeg("-f", "lavfi", "-i", `color=c=${colour}:s=${size}:r=30:d=${length}`, "-pix_fmt", "yuv420p", "-c:v", "libx264", at(name));
film("room.mp4", "0x202020", 4);
ffmpeg("-f", "lavfi", "-i", "color=c=0x1040c0:s=640x360:r=30:d=2", "-pix_fmt", "yuv420p", "-c:v", "libvpx", "-b:v", "500k", at("sea.webm"));
for (const [name, colour] of [["a.png", "red"], ["b.png", "green"], ["c.png", "blue"]]) ffmpeg("-f", "lavfi", "-i", `color=c=${colour}:s=640x360`, "-frames:v", 1, at(name));
ffmpeg("-f", "lavfi", "-i", "color=c=0x1040c0:s=330x186", "-frames:v", 1, at("small.jpg"));
ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:duration=2", at("rain.mp3"));

// ---- the libraries

const commons = (id, { title, mime, file, ...info }) => ({
	pageid: id,
	title: `File:${title}`,
	videoinfo: [{ size: 50_000, mime, url: `https://upload.wikimedia.org/${file}`, thumburl: "https://thumb.wikimedia.org/small.jpg", descriptionurl: `https://commons.wikimedia.org/wiki/File:${id}`, extmetadata: { License: { value: "cc-by-4.0" }, Artist: { value: "<b>Ana</b>" }, ObjectName: { value: title } }, derivatives: [], ...info }],
});
const COMMONS = {
	video: [commons(1, { title: "Quiet sea", mime: "video/webm", file: "sea.webm", width: 640, height: 360, duration: 2 })],
	bitmap: [commons(2, { title: "Red wall", mime: "image/png", file: "a.png", width: 640, height: 360 })],
	audio: [commons(3, { title: "Rain", mime: "audio/mpeg", file: "rain.mp3", duration: 2 })],
};
const NASA = {
	collection: {
		items: [
			{ data: [{ nasa_id: "slow-one", title: "Slow rocket", media_type: "video", center: "KSC" }], links: [{ rel: "preview", render: "image", href: "https://images-assets.nasa.gov/small.jpg" }] },
			{ data: [{ nasa_id: "not-free", title: "Somebody else's", media_type: "video", photographer: "Getty Images" }], links: [] },
		],
		links: [],
	},
};
await app.evaluate(({ protocol, session }, { folder, pages, nasa }) => {
	const { readFileSync } = process.getBuiltinModule("node:fs");
	const state = { asked: [], fonts: [], isOffline: false };
	globalThis.stockTest = state;
	const json = (data) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
	const types = { webm: "video/webm", jpg: "image/jpeg", png: "image/png", mp3: "audio/mpeg" };
	// Titles and templates ask for their fonts here. Without them they use the ones that are there.
	protocol.handle("https", (request) => {
		state.fonts.push(request.url);
		return new Response("", { headers: { "content-type": "text/css", "access-control-allow-origin": "*" } });
	});
	// The app searches in a session of its own (createStockRequest in main.mjs).
	session.fromPartition("stock-media").protocol.handle("https", async (request) => {
		const url = new URL(request.url);
		state.asked.push(request.url);
		if (state.isOffline) return Response.error();
		if (url.hostname === "commons.wikimedia.org") {
			const words = url.searchParams.get("srsearch");
			if (words) {
				const found = words.startsWith("ocean") ? pages[words.match(/filetype:(\w+)/)[1]] : [];
				return json({ query: { searchinfo: { totalhits: found.length }, search: found.map(({ pageid }) => ({ pageid })) } });
			}
			const ids = url.searchParams.get("pageids").split("|").map(Number);
			return json({ query: { pages: Object.values(pages).flat().filter(({ pageid }) => ids.includes(pageid)) } });
		}
		if (url.pathname === "/search") return json(url.searchParams.get("q").startsWith("ocean") && url.searchParams.get("media_type") === "video" ? nasa : { collection: { items: [], links: [] } });
		if (url.pathname.startsWith("/asset/")) return json({ collection: { items: [{ href: "https://images-assets.nasa.gov/rocket~large.mp4" }] } });
		if (url.hostname === "api.openverse.org") return json({ results: [], page_count: 0 });
		const name = url.pathname.split("/").at(-1);
		if (name.startsWith("rocket")) {
			// Never finishes by itself.
			return new Response(new ReadableStream({ start: (stream) => stream.enqueue(new Uint8Array(20_000)) }), { headers: { "content-type": "video/mp4", "content-length": "1000000" } });
		}
		return new Response(readFileSync(`${folder}/${name}`), { headers: { "content-type": types[name.split(".").at(-1)] } });
	});
}, { folder: fixtures, pages: COMMONS, nasa: NASA });
const asked = () => app.evaluate(() => globalThis.stockTest.asked);

// ---- recording

const media = {};
const recordButton = window.getByTestId("record-voice");
await step("a project with a short film", async () => {
	await callTool("create_project", { name: "Library", width: 640, height: 360, fps: 30 });
	const { imported } = await callTool("import_media", { paths: ["room.mp4", "a.png", "b.png", "c.png"].map(at) });
	for (const { mediaId, name } of imported) media[name.split(".")[0]] = mediaId;
	await callTool("add_clip", { mediaId: media.room, start: 0 });
	await callTool("set_playhead", { time: 0.5 });
});

const voices = async () => (await timeline()).tracks.filter(({ type }) => type === "audio").flatMap(({ clips }) => clips);
await step("calling off the countdown leaves nothing behind", async () => {
	await recordButton.click();
	await window.getByRole("button", { name: "Cancel recording" }).waitFor();
	await window.waitForTimeout(600);
	await shot("countdown");
	await recordButton.click();
	await window.getByRole("button", { name: "Record your voice" }).waitFor();
	assert.equal((await voices()).length, 0);
});

await step("a voice lands where the playhead was, and can be heard", async () => {
	await recordButton.click();
	await window.getByRole("button", { name: "Stop recording" }).waitFor({ timeout: 10_000 });
	const begun = Date.now();
	await window.waitForTimeout(1800);
	await shot("recording");
	const spoken = (Date.now() - begun) / 1000;
	await recordButton.click();
	const [voice] = await until("the recording", async () => ((await voices()).length > 0 ? voices() : null));
	near(voice.start, 0.5, 0.15, "its start");
	near(voice.duration, spoken + 0.15, 0.35, "its length");
	const { media: heard } = await callTool("listen", { start: 0.5, end: 2, sound: true });
	const wav = Buffer.from(heard.find(({ mimeType }) => mimeType === "audio/wav").base64, "base64");
	let loudest = 0;
	for (let i = wav.indexOf("data") + 8; i + 1 < wav.length; i += 2) loudest = Math.max(loudest, Math.abs(wav.readInt16LE(i)));
	assert.ok(loudest > 300, `the stand-in microphone beeps; the loudest sample is ${loudest}`);
	await shot("recorded");
	return `${voice.duration.toFixed(2)} s of ${spoken.toFixed(2)}, loudest ${loudest}`;
});

await step("it stops by itself at the end of the video", async () => {
	await clear();
	await callTool("add_clip", { mediaId: media.room, start: 0 });
	await callTool("set_playhead", { time: 3 });
	await recordButton.click();
	await window.getByRole("button", { name: "Stop recording" }).waitFor({ timeout: 10_000 });
	const [voice] = await until("the end", async () => ((await voices()).length > 0 ? voices() : null));
	near(voice.start + voice.duration, 4, 0.1, "its end");
});

// ---- stock

const search = async (words) => {
	await window.getByLabel("Search free media").fill(words);
	await window.getByLabel("Search free media").press("Enter");
	await window.locator('section[aria-busy="false"]').waitFor();
};
await step("stock: only free videos are listed, with their pictures and authors", async () => {
	await clear();
	await panel("Stock");
	await search("ocean");
	await window.getByText("Quiet sea").first().waitFor();
	await window.getByText("Slow rocket").first().waitFor();
	assert.equal(await window.getByText("Somebody else's").count(), 0, "work of others is left out");
	await until("the pictures", async () => (await window.locator("section img").count()) === 2);
	await shot("stock");
});

await step("stock: a video goes into the project and onto the timeline", async () => {
	const card = window.locator("section[aria-label^='Results'] > div > div").filter({ hasText: "Quiet sea" }).first();
	await card.hover();
	await card.getByRole("button").first().click();
	const [clip] = await until("the clip", async () => ((await allClips()).length > 0 ? allClips() : null));
	near(clip.duration, 2, 0.05, "its length");
	const [r, g, b] = (await frame(clip.start + 1)).at(0.5, 0.5);
	assert.ok(b > 150 && r < 60 && g < 100, `the sea is blue: ${r}, ${g}, ${b}`);
});

await step("stock: a download can be stopped", async () => {
	const before = (await allClips()).length;
	const card = window.locator("section[aria-label^='Results'] > div > div").filter({ hasText: "Slow rocket" }).first();
	await card.hover();
	await card.getByRole("button").first().click();
	await window.getByLabel("Stop downloading Slow rocket").click();
	await window.getByLabel("Stop downloading Slow rocket").waitFor({ state: "detached" });
	assert.equal((await allClips()).length, before);
});

await step("stock: photos and sounds through the agent, with their credits", async () => {
	for (const [kind, name] of [["image", "Red wall"], ["audio", "Rain"]]) {
		const { items } = await callTool("search_stock", { query: "ocean", kind });
		const item = items.find(({ title }) => title === name);
		assert.ok(item, `${name} among ${JSON.stringify(items).slice(0, 200)}`);
		const added = await callTool("add_stock", { itemId: item.id, start: 2 });
		assert.match(JSON.stringify(added), /Ana/);
		assert.match(JSON.stringify(added), /CC BY 4\.0/);
	}
	assert.equal((await allClips()).length, 3);
});

await step("stock: nothing found, and no internet", async () => {
	await panel("Stock");
	await search("qwertz");
	await window.getByText(/Nothing free to use was found/).waitFor();
	await app.evaluate(() => {
		globalThis.stockTest.isOffline = true;
	});
	const known = problems.length;
	await search("ocean two");
	await window.getByRole("alert").first().waitFor();
	await shot("stock-offline");
	problems.splice(known);
	await app.evaluate(() => {
		globalThis.stockTest.isOffline = false;
	});
});

await step("only the libraries were asked, and only for the words", async () => {
	const hosts = [...new Set((await asked()).map((url) => new URL(url).hostname))].sort();
	const known = ["api.openverse.org", "commons.wikimedia.org", "images-api.nasa.gov", "images-assets.nasa.gov", "thumb.wikimedia.org", "upload.wikimedia.org"];
	for (const host of hosts) assert.ok(known.includes(host), `${host} was asked`);
	for (const host of ["commons.wikimedia.org", "images-api.nasa.gov", "upload.wikimedia.org"]) assert.ok(hosts.includes(host), `${host} wasn't answered here`);
	return hosts.join(", ");
});

// ---- templates and formulas

await step("a template by hand: pick clips, make the edit, undo it in one go", async () => {
	await clear();
	await callTool("set_playhead", { time: 0 });
	await panel("Templates");
	await window.getByTestId("template-beat-cuts").click();
	await window.getByRole("button", { name: "Pick all" }).click();
	await shot("template-clips");
	await window.getByRole("button", { name: /^Make the edit with/ }).click();
	const clips = await until("the edit", async () => ((await allClips()).length > 3 ? allClips() : null));
	await window.waitForTimeout(500);
	await shot("template-made");
	await callTool("undo");
	assert.equal((await allClips()).length, 0, "one undo takes it all back");
	await callTool("redo");
	return `${clips.length} clips`;
});

await step("the timeline can be kept as a template of one's own", async () => {
	await panel("Templates");
	await window.getByLabel("More for templates").click();
	await window.getByRole("menuitem", { name: "Save timeline as template" }).click();
	await window.getByLabel("Name of the template").fill("Mine");
	await window.getByLabel("Name of the template").press("Enter");
	await window.getByText("My templates").waitFor();
	await shot("own-template");
	await clear();
	await window.getByRole("button", { name: "Mine", exact: true }).first().click();
	await window.getByRole("button", { name: "Pick all" }).click();
	await window.getByRole("button", { name: /^Make the edit with/ }).click();
	await until("the edit", async () => (await allClips()).length > 3);
});

await step("a formula by hand moves a picture, and a wrong one says why", async () => {
	await clear();
	const card = await callTool("add_clip", { mediaId: media.a, start: 0, duration: 4 });
	await callTool("update_clip", { elementId: card.id, scale: 0.2 });
	await callTool("set_playhead", { time: 1 });
	await window.locator(`[data-element-id="${card.id}"] button`).first().click();
	const inspector = window.getByTestId("inspector");
	await inspector.getByRole("tab", { name: "Transform", exact: true }).click();
	await inspector.getByRole("button", { name: "Add a Position X formula" }).click();
	const box = window.getByRole("textbox", { name: "Position X formula" });
	await box.fill("value +* 2");
	await window.waitForTimeout(400);
	await shot("formula-wrong");
	await box.fill("value + time * 60");
	await box.press("Control+Enter");
	await window.keyboard.press("Escape");
	const formulas = await until("the formula", async () => (await allClips())[0].formulas);
	assert.ok(JSON.stringify(formulas).includes("value + time * 60"), JSON.stringify(formulas));
	const middle = async (time) => {
		const { data, info } = await frame(time);
		let [sum, count] = [0, 0];
		for (let x = 0; x < info.width; x++) {
			if (data[(Math.floor(info.height / 2) * info.width + x) * 3] < 150) continue;
			sum += x;
			count++;
		}
		return ((sum / count + 0.5) / info.width) * 640 - 320;
	};
	near(await middle(1), 60, 4, "after one second");
	near(await middle(3), 180, 4, "after three seconds");
	await shot("formula");
});

await step("a save that fails is said, and nothing is lost", async () => {
	const canReach = await window.evaluate(() => {
		const project = window.__asTimelineAudio?.editor.project;
		if (!project) return false;
		// Stands for a full disk.
		project.saveCurrentProject = async () => false;
		return true;
	});
	if (!canReach) return "skipped: needs a build made with AS_TIMELINE_TEST=1";
	const state = window.getByTestId("save-state");
	await callTool("add_text", { text: "not on the disk", start: 0, duration: 1 });
	await state.getByText("Not saved").waitFor({ timeout: 10_000 });
	await window.getByText("Couldn't save the project", { exact: true }).waitFor();
	await assert.rejects(callTool("create_project", { name: "Another" }), /can't be saved/);
	await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
	await window.getByRole("button", { name: "Close without saving" }).waitFor();
	await shot("not-saved");
	assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, "the window stays");
	await window.evaluate(() => delete window.__asTimelineAudio.editor.project.saveCurrentProject);
	await state.getByText("Saved", { exact: true }).waitFor({ timeout: 15_000 });
	assert.ok(JSON.stringify(await timeline()).includes("not on the disk"));
});

await step("fonts come from Google Fonts, and nothing else goes out", async () => {
	const hosts = [...new Set(await app.evaluate(() => globalThis.stockTest.fonts.map((url) => new URL(url).hostname)))];
	for (const host of hosts) assert.match(host, /^fonts\.(googleapis|gstatic)\.com$/);
	return hosts.join(", ") || "none asked for";
});

await finish();
