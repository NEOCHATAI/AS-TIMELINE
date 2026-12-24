// Searches free media libraries and fetches files from them. Done here and not
// in the page, so the page itself keeps no way to reach other sites.

import { randomBytes } from "node:crypto";
import { createWriteStream, rmSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { isFileUrl, isSearchUrl, MAX_MEDIA_BYTES, mediaType, searchUrl, STOCK_CLIENT } from "./stock-rules.mjs";
import { APP_ORIGIN } from "./web-protocol.mjs";

const MAX_ANSWER_BYTES = 5 * 1024 * 1024;
const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_DOWNLOADS = 4;
const ANSWER_TIMEOUT_MS = 25_000;
const SILENCE_TIMEOUT_MS = 30_000;
const PROGRESS_EVERY_MS = 100;

class StockError extends Error {
	/** @param {"cancelled"|"offline"|"not-allowed"|"not-found"|"busy"|"too-big"|"wrong-type"|"failed"} reason */
	constructor(reason) {
		super(reason);
		this.reason = reason;
	}
}

const reasonOf = (error, signal) => (error instanceof StockError ? error.reason : signal.aborted ? "cancelled" : "failed");

const header = (response, name) => {
	const value = response.headers[name];
	return Array.isArray(value) ? value[0] : value;
};

/**
 * @param request Electron's net.request, or a stand-in in tests.
 * @param folder Where files wait until the editor has taken them. Emptied at the start.
 */
export function createStock({ request, folder, importTokens, sendProgress }) {
	rmSync(folder, { recursive: true, force: true });
	const downloads = new Map();
	const waiting = new Map();

	/** One GET without cookies. A redirect is only followed to an allowed address. */
	function open(url, isAllowed, signal) {
		if (!isAllowed(url)) return Promise.reject(new StockError("not-allowed"));
		return new Promise((resolve, reject) => {
			if (signal.aborted) return reject(new StockError("cancelled"));
			const call = request({ method: "GET", url, redirect: "manual", credentials: "omit", referrerPolicy: "no-referrer" });
			const stop = (reason) => {
				reject(new StockError(reason));
				call.abort();
			};
			let redirects = 0;
			signal.addEventListener("abort", () => stop("cancelled"), { once: true });
			call.setHeader("User-Agent", STOCK_CLIENT);
			call.on("redirect", (_status, _method, next) => {
				redirects += 1;
				if (redirects <= MAX_REDIRECTS && isAllowed(next)) call.followRedirect();
				else stop("not-allowed");
			});
			call.on("response", resolve);
			call.on("error", () => reject(new StockError("offline")));
			call.end();
		});
	}

	async function readAll(response, maxBytes) {
		const chunks = [];
		let bytes = 0;
		for await (const chunk of response) {
			bytes += chunk.length;
			if (bytes > maxBytes) throw new StockError("too-big");
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	}

	/** The answer of a library as data. The page checks what is in it. */
	async function search(query) {
		const url = searchUrl(query);
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), ANSWER_TIMEOUT_MS);
		try {
			const response = await open(url, isSearchUrl, controller.signal);
			const body = await readAll(response, MAX_ANSWER_BYTES);
			const isJson = String(header(response, "content-type")).includes("json");
			return { status: response.statusCode, data: isJson ? JSON.parse(body.toString("utf8")) : null };
		} catch (error) {
			// Nobody can cancel a search, so a stopped one took too long.
			return { status: 0, data: null, reason: controller.signal.aborted ? "offline" : reasonOf(error, controller.signal) };
		} finally {
			clearTimeout(timer);
			controller.abort();
		}
	}

	/** A small picture for the results, or null when there is none. */
	async function picture(url) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), ANSWER_TIMEOUT_MS);
		try {
			const response = await open(url, isFileUrl, controller.signal);
			const type = mediaType("image", header(response, "content-type"));
			if (response.statusCode !== 200 || !type) return null;
			return { type, bytes: await readAll(response, MAX_PICTURE_BYTES) };
		} catch {
			return null;
		} finally {
			clearTimeout(timer);
			controller.abort();
		}
	}

	/** Fetches one file to disk. The editor then reads it from the returned address and lets it go. */
	async function download({ id, url, kind, maxBytes = MAX_MEDIA_BYTES }) {
		if (typeof id !== "string" || id.length > 400 || downloads.has(id)) return { ok: false, reason: "failed" };
		if (downloads.size >= MAX_DOWNLOADS) return { ok: false, reason: "busy" };
		const limit = Number.isSafeInteger(maxBytes) && maxBytes > 0 ? Math.min(maxBytes, MAX_MEDIA_BYTES) : MAX_MEDIA_BYTES;
		const controller = new AbortController();
		downloads.set(id, controller);
		const token = randomBytes(16).toString("hex");
		const file = path.join(folder, token);
		let hasStalled = false;
		const stall = () => {
			hasStalled = true;
			controller.abort();
		};
		let timer = setTimeout(stall, SILENCE_TIMEOUT_MS);
		try {
			const response = await open(url, isFileUrl, controller.signal);
			if (response.statusCode === 404 || response.statusCode === 410) throw new StockError("not-found");
			if (response.statusCode === 429 || response.statusCode === 503) throw new StockError("busy");
			if (response.statusCode !== 200) throw new StockError("failed");
			const mimeType = mediaType(kind, header(response, "content-type"));
			if (!mimeType) throw new StockError("wrong-type");
			const total = Number(header(response, "content-length")) || null;
			if (total > limit) throw new StockError("too-big");

			await mkdir(folder, { recursive: true });
			let received = 0;
			let toldAt = 0;
			await pipeline(
				response,
				async function* count(source) {
					for await (const chunk of source) {
						received += chunk.length;
						if (received > limit) throw new StockError("too-big");
						clearTimeout(timer);
						timer = setTimeout(stall, SILENCE_TIMEOUT_MS);
						if (Date.now() - toldAt > PROGRESS_EVERY_MS) {
							toldAt = Date.now();
							sendProgress({ id, received, total });
						}
						yield chunk;
					}
				},
				createWriteStream(file, { flags: "wx" }),
				{ signal: controller.signal },
			);
			if (received === 0 || (total && received < total)) throw new StockError("failed");
			importTokens.set(token, { path: file, mimeType });
			waiting.set(token, file);
			return { ok: true, token, url: `${APP_ORIGIN}/__import/${token}`, mimeType, bytes: received };
		} catch (error) {
			await rm(file, { force: true }).catch(() => {});
			return { ok: false, reason: hasStalled ? "offline" : reasonOf(error, controller.signal) };
		} finally {
			clearTimeout(timer);
			downloads.delete(id);
			controller.abort();
		}
	}

	const cancel = (id) => downloads.get(id)?.abort();

	/** The editor has its own copy now. Only files from here can be let go. */
	async function release(token) {
		const file = waiting.get(token);
		if (!file) return;
		waiting.delete(token);
		importTokens.delete(token);
		await rm(file, { force: true }).catch(() => {});
	}

	return { search, picture, download, cancel, release };
}
