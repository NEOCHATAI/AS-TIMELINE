// Serves the static editor bundle at astimeline://app/ with a strict
// Content-Security-Policy. No web server and no network port.

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

export const APP_ORIGIN = "astimeline://app";

// The only hosts the app may ever contact: web fonts you pick, and the speech
// model for auto captions (downloaded once; your audio stays on this PC).
const REMOTE_HOSTS = [
	/^fonts\.googleapis\.com$/,
	/^fonts\.gstatic\.com$/,
	/(^|\.)huggingface\.co$/,
	/(^|\.)hf\.co$/,
];

export function isAllowedRemote(url) {
	const { protocol, hostname } = new URL(url);
	return protocol === "https:" && REMOTE_HOSTS.some((pattern) => pattern.test(hostname));
}

const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json",
	".txt": "text/plain; charset=utf-8",
	".wasm": "application/wasm",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".webp": "image/webp",
	".avif": "image/avif",
	".ico": "image/x-icon",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
};

function contentSecurityPolicy(inlineHashes) {
	return [
		"default-src 'self'",
		`script-src 'self' blob: 'wasm-unsafe-eval' ${inlineHashes.join(" ")}`.trim(),
		"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
		"font-src 'self' data: https://fonts.gstatic.com",
		"img-src 'self' data: blob:",
		"media-src 'self' data: blob:",
		"worker-src 'self' blob:",
		"connect-src 'self' data: blob: https://fonts.googleapis.com https://fonts.gstatic.com https://huggingface.co https://*.huggingface.co https://*.hf.co",
		"object-src 'none'",
		"base-uri 'self'",
		"frame-src 'none'",
		"form-action 'none'",
	].join("; ");
}

/** Next.js inlines its bootstrap data, so allow exactly those scripts by hash. */
export function inlineScriptHashes(html) {
	const hashes = new Set();
	for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
		if (/\ssrc\s*=/i.test(attributes) || !body) continue;
		hashes.add(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
	}
	return [...hashes];
}

/** Maps a URL path to a file inside root, or null if it escapes root. */
export function resolveInside(root, pathname) {
	let decoded;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return null;
	}
	if (decoded.includes("\0")) return null;
	const file = path.join(root, decoded.endsWith("/") ? `${decoded}index.html` : decoded);
	const relative = path.relative(root, file);
	return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? file : null;
}

/**
 * Next's static export writes nested prefetch data as __next.a/__PAGE__.txt but
 * its router asks for __next.a.__PAGE__.txt.
 */
export function segmentDataFallback(file) {
	const match = /^__next.(.+).txt$/.exec(path.basename(file));
	if (!match || !match[1].includes(".")) return null;
	return path.join(path.dirname(file), `__next.${match[1].replaceAll(".", "/")}.txt`);
}

async function isFile(file) {
	try {
		return (await stat(file)).isFile();
	} catch {
		return false;
	}
}

export function createWebHandler({ root, importTokens, devServer = null }) {
	const pages = new Map();

	async function page(file, status = 200) {
		let entry = pages.get(file);
		if (!entry) {
			const html = await readFile(file, "utf8");
			entry = { html, policy: contentSecurityPolicy(inlineScriptHashes(html)) };
			pages.set(file, entry);
		}
		return new Response(entry.html, {
			status,
			headers: { "content-type": TYPES[".html"], "content-security-policy": entry.policy },
		});
	}

	return async function handle(request) {
		const url = new URL(request.url);
		if (url.host !== "app") return new Response(null, { status: 404 });

		if (url.pathname.startsWith("/__import/")) {
			const media = importTokens.get(url.pathname.slice("/__import/".length));
			if (!media) return new Response(null, { status: 404 });
			return new Response(Readable.toWeb(createReadStream(media.path)), {
				headers: { "content-type": media.mimeType },
			});
		}

		if (devServer) {
			const response = await fetch(new URL(url.pathname + url.search, devServer), {
				method: request.method,
				headers: Object.fromEntries([...request.headers].filter(([key]) => /^(accept|rsc|next-)/i.test(key))),
			});
			const headers = new Headers(response.headers);
			headers.delete("content-encoding");
			headers.delete("content-length");
			return new Response(response.body, { status: response.status, headers });
		}

		let file = resolveInside(root, url.pathname);
		if (!file) return new Response(null, { status: 400 });
		if (!(await isFile(file))) {
			const segment = segmentDataFallback(file);
			if (segment && (await isFile(segment))) file = segment;
		}
		if (!(await isFile(file))) {
			const index = path.join(file, "index.html");
			if (!(await isFile(index))) return page(path.join(root, "404.html"), 404);
			file = index;
		}

		const extension = path.extname(file).toLowerCase();
		if (extension === ".html") return page(file);
		return new Response(Readable.toWeb(createReadStream(file)), {
			headers: {
				"content-type": TYPES[extension] ?? "application/octet-stream",
				"content-security-policy": contentSecurityPolicy([]),
			},
		});
	};
}
