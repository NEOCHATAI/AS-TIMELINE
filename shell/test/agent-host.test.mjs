// The hand-over of agent requests to the editor page, with a pretend window.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { createAgentHost } from "../src/agent-host.mjs";
import { connectionFile } from "../src/config.mjs";

const dataDir = mkdtempSync(path.join(process.env.AS_TIMELINE_TEST_TMP ?? os.tmpdir(), "agent-host-"));
/** Every request the window was sent, in order. The page may or may not be listening. */
let sent = [];
const window = { webContents: { send: (channel, payload) => channel === "agent:request" && sent.push(payload) } };
const host = createAgentHost({ dataDir, getWindow: () => window, importTokens: new Map(), exportFiles: {} });

const until = async (condition) => {
	for (let i = 0; i < 200 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
	assert.ok(condition(), "nothing happened within two seconds");
};

function call(tool, args = {}) {
	const { pipe, token } = JSON.parse(readFileSync(connectionFile(dataDir), "utf8"));
	return new Promise((resolve, reject) => {
		const socket = net.connect(pipe, () => socket.write(`${JSON.stringify({ id: 1, token, tool, args })}\n`));
		socket.once("error", reject);
		socket.once("data", (chunk) => {
			socket.end();
			resolve(JSON.parse(String(chunk)));
		});
	});
}

before(async () => {
	host.start();
	await until(() => {
		try {
			return Boolean(readFileSync(connectionFile(dataDir), "utf8"));
		} catch {
			return false;
		}
	});
});
after(() => {
	host.stop();
	rmSync(dataDir, { recursive: true, force: true });
});

const options = { timeout: 5000 };

test("a request sent to a page on its way out reaches the next page", options, async () => {
	sent = [];
	host.setRendererReady(false);
	host.setRendererReady(true); // the old page's last word, after the reload began
	const answer = call("list_projects");
	await until(() => sent.length === 1);
	host.setRendererReady(true); // the new page
	await until(() => sent.length === 2);
	assert.equal(sent[1].id, sent[0].id, "the page can tell that it is the same request");
	host.handleReceived(sent[1].id);
	host.handleResponse({ id: sent[1].id, ok: true, result: ["one"] });
	assert.deepEqual((await answer).result, ["one"]);
});

test("a request a page had begun is not run a second time by the next one", options, async () => {
	sent = [];
	const answer = call("list_projects");
	await until(() => sent.length === 1);
	host.handleReceived(sent[0].id);
	host.setRendererReady(true);
	const { ok, error } = await answer;
	assert.equal(ok, false);
	assert.match(error, /reloaded/);
	assert.equal(sent.length, 1);
});
