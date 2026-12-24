import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { createExportFiles, SAVED_TYPES } from "../src/export-files.mjs";

const dir = mkdtempSync(path.join(os.tmpdir(), "as-timeline-export-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const files = createExportFiles();

test("pieces land where they belong, and only a finished file gets its name", async () => {
	const target = path.join(dir, "video.mp4");
	const token = await files.begin(target);
	await files.write(token, new Uint8Array([1, 2, 3, 4]).buffer, 0);
	await files.write(token, new Uint8Array([5, 6]).buffer, 4);
	await files.write(token, new Uint8Array([9]).buffer, 1);
	assert.equal(existsSync(target), false);
	assert.deepEqual(await files.finish(token), { path: target, bytes: 6 });
	assert.deepEqual([...readFileSync(target)], [1, 9, 3, 4, 5, 6]);
});

test("every type the editor saves is known here", () => {
	const web = (file) => readFileSync(new URL(`../../apps/web/src/${file}`, import.meta.url), "utf8");
	const used = [
		...[...web("interchange/write.ts").matchAll(/extension: "(\w+)"/g)].map(([, type]) => type),
		...[...web("interchange/app/export-project.ts").matchAll(/extension: "(\w+)"/g)].map(([, type]) => type),
		web("interchange/package/project-package.ts").match(/PACKAGE_EXTENSION = "(\w+)"/)[1],
		...web("export/index.ts").match(/EXPORT_FORMAT_VALUES = \[(.+?)\]/)[1].match(/\w+/g),
	];
	assert.ok(used.length >= 14, `found only ${used}`);
	assert.deepEqual(used.filter((type) => !Object.hasOwn(SAVED_TYPES, type)), []);
});

test("a stopped export leaves nothing behind", async () => {
	const before = readdirSync(dir).length;
	const token = await files.begin(path.join(dir, "stopped.mp4"));
	await files.write(token, new Uint8Array(10).buffer, 0);
	await files.discard(token);
	await files.discard(token);
	assert.equal(readdirSync(dir).length, before);
	await assert.rejects(files.write(token, new Uint8Array(1).buffer, 0), /No such export/);
});

test("a finished render is never thrown away", async () => {
	const target = path.join(dir, "taken.mp4");
	const token = await files.begin(target);
	await files.write(token, new Uint8Array([7]).buffer, 0);
	writeFileSync(target, "someone else's");
	await assert.rejects(files.finish(token, { check: () => "It appeared while rendering." }), /kept at/);
	await files.discard(token);
	assert.equal(readFileSync(target, "utf8"), "someone else's");
	assert.ok(readdirSync(dir).some((name) => name.startsWith("taken.mp4.") && name.endsWith(".part")));
});
