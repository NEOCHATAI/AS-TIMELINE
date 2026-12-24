// Asks where to save, then writes the file piece by piece. In the desktop app
// that goes straight to disk; elsewhere through a temporary file.

import { getHost, type AsHost } from "@/agent/host";
import { downloadBlob } from "@/utils/browser";
import { safeFileName } from "../package/project-package";
import type { ByteSink } from "../package/zip-writer";
import { ExchangeError } from "../types";

export interface SavedFile {
	name: string;
	/** Known in the desktop app only. */
	path: string | null;
}

const CHUNK_BYTES = 4 * 1024 * 1024;
const TEMPORARY_FOLDER = "interchange-exports";
const KEEP_TEMPORARY_MS = 60 * 60 * 1000;

/** Gathers small writes, so big files don't take thousands of round trips. */
function bufferWrites({
	write,
}: {
	write: (args: { position: number; bytes: Uint8Array<ArrayBuffer> }) => Promise<void>;
}): ByteSink & { flush(): Promise<void> } {
	let waiting: Uint8Array<ArrayBuffer>[] = [];
	let waitingBytes = 0;
	let position = 0;
	const flush = async () => {
		if (waitingBytes === 0) return;
		const bytes = new Uint8Array(waitingBytes);
		let at = 0;
		for (const chunk of waiting) {
			bytes.set(chunk, at);
			at += chunk.length;
		}
		waiting = [];
		waitingBytes = 0;
		await write({ position, bytes });
		position += bytes.length;
	};
	return {
		flush,
		async write(chunk) {
			waiting.push(chunk);
			waitingBytes += chunk.length;
			if (waitingBytes >= CHUNK_BYTES) await flush();
		},
		async patch(args) {
			await flush();
			await write(args);
		},
	};
}

async function saveThroughHost({
	host,
	token,
	path,
	write,
}: {
	host: AsHost;
	token: string;
	path: string;
	write: (sink: ByteSink) => Promise<void>;
}): Promise<SavedFile> {
	const sink = bufferWrites({
		write: ({ position, bytes }) => host.export.write(token, bytes.buffer, position),
	});
	try {
		await write(sink);
		await sink.flush();
	} catch (error) {
		await host.export.discard(token);
		throw error;
	}
	const saved = await host.export.finish(token);
	return { name: saved.path.split(/[\\/]/).at(-1) ?? path, path: saved.path };
}

/** Earlier downloads may still be copying, so only old ones are cleared. */
async function openTemporaryFolder(): Promise<FileSystemDirectoryHandle> {
	const root = await navigator.storage.getDirectory();
	const folder = await root.getDirectoryHandle(TEMPORARY_FOLDER, { create: true });
	for await (const name of folder.keys()) {
		const created = Number.parseInt(name, 10);
		if (Date.now() - created > KEEP_TEMPORARY_MS) await folder.removeEntry(name).catch(() => {});
	}
	return folder;
}

async function saveAsDownload({
	filename,
	write,
}: {
	filename: string;
	write: (sink: ByteSink) => Promise<void>;
}): Promise<SavedFile> {
	const folder = await openTemporaryFolder();
	const temporaryName = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
	const handle = await folder.getFileHandle(temporaryName, { create: true });
	const stream = await handle.createWritable();
	const sink = bufferWrites({
		write: ({ position, bytes }) => stream.write({ type: "write", position, data: bytes }),
	});
	try {
		await write(sink);
		await sink.flush();
		await stream.close();
	} catch (error) {
		await stream.abort().catch(() => {});
		await folder.removeEntry(temporaryName).catch(() => {});
		throw error;
	}
	downloadBlob({ blob: await handle.getFile(), filename });
	return { name: filename, path: null };
}

/** Null when the person changes their mind about where to save. */
export async function saveFile({
	name,
	extension,
	write,
}: {
	name: string;
	extension: string;
	write: (sink: ByteSink) => Promise<void>;
}): Promise<SavedFile | null> {
	const host = getHost();
	if (host) {
		const target = await host.export.begin({ name, extension }).catch((error) => {
			console.error("Couldn't start the file:", error);
			throw new ExchangeError("The file can't be written there. Choose another folder.");
		});
		return target && saveThroughHost({ host, ...target, write });
	}
	return saveAsDownload({ filename: safeFileName(`${name}.${extension}`), write });
}
