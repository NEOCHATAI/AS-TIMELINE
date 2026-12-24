// Reads .zip files with nothing but the browser. Only the index is trusted as
// far as it can be checked: sizes are counted while unpacking.

import { PackError } from "./types";

const MAX_ENTRIES = 5000;
const MAX_ENTRY_BYTES = 512 * 1024 * 1024;
const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;
/** Real files don't shrink more than this; zip bombs do. */
const MAX_RATIO = 250;
const SMALL = 8 * 1024 * 1024;

export interface ZipEntry {
	/** Cleaned path with forward slashes. */
	path: string;
	size: number;
	read(): Promise<Uint8Array<ArrayBuffer>>;
}

/** The path without tricks, or null when it tries to leave the zip. */
export function cleanPath(raw: string): string | null {
	const path = raw.replaceAll("\\", "/");
	if (path.startsWith("/") || /^[a-z]:/i.test(path) || path.includes("\0")) return null;
	const parts = path.split("/").filter((part) => part !== "" && part !== ".");
	return parts.includes("..") || parts.length === 0 ? null : parts.join("/");
}

async function inflate(data: Uint8Array<ArrayBuffer>, expected: number): Promise<Uint8Array<ArrayBuffer>> {
	const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
	const out = new Uint8Array(expected);
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (length + value.length > expected) {
			await reader.cancel();
			throw new PackError("a file in the zip is bigger than it says");
		}
		out.set(value, length);
		length += value.length;
	}
	if (length !== expected) throw new PackError("a file in the zip is incomplete");
	return out;
}

export async function openZip(file: Blob): Promise<ZipEntry[]> {
	// The index is at the end, after at most 64 KB of comment.
	const tailStart = Math.max(0, file.size - 65_557);
	const tail = new DataView(await file.slice(tailStart).arrayBuffer());
	let end = -1;
	for (let i = tail.byteLength - 22; i >= 0; i--) {
		if (tail.getUint32(i, true) === 0x06054b50) {
			end = i;
			break;
		}
	}
	if (end < 0) throw new PackError("it isn't a readable zip file");
	const count = tail.getUint16(end + 10, true);
	const size = tail.getUint32(end + 12, true);
	const start = tail.getUint32(end + 16, true);
	if (count === 0xffff || start === 0xffffffff) throw new PackError("it is a zip64 archive; unpack it and add the files instead");
	if (count > MAX_ENTRIES) throw new PackError(`the zip has ${count} files; the limit is ${MAX_ENTRIES}`);
	if (start + size > file.size) throw new PackError("the zip is damaged");

	const index = new DataView(await file.slice(start, start + size).arrayBuffer());
	const entries: ZipEntry[] = [];
	let at = 0;
	let total = 0;
	for (let i = 0; i < count; i++) {
		if (at + 46 > index.byteLength || index.getUint32(at, true) !== 0x02014b50) throw new PackError("the zip is damaged");
		const flags = index.getUint16(at + 8, true);
		const method = index.getUint16(at + 10, true);
		const packed = index.getUint32(at + 20, true);
		const unpacked = index.getUint32(at + 24, true);
		const [nameLength, extraLength, commentLength] = [28, 30, 32].map((offset) => index.getUint16(at + offset, true));
		const offset = index.getUint32(at + 42, true);
		if (at + 46 + nameLength > index.byteLength) throw new PackError("the zip is damaged");
		const raw = new TextDecoder().decode(new Uint8Array(index.buffer, index.byteOffset + at + 46, nameLength));
		at += 46 + nameLength + extraLength + commentLength;
		const path = cleanPath(raw);
		if (!path || raw.endsWith("/")) continue;
		total += unpacked;
		if (total > MAX_TOTAL_BYTES) throw new PackError("the zip unpacks to more than 1 GB; add its files in smaller groups");
		entries.push({
			path,
			size: unpacked,
			read: async () => {
				if (flags & 1) throw new PackError("it is locked with a password");
				if (method !== 0 && method !== 8) throw new PackError("it is packed in a way this app can't read");
				if (unpacked > MAX_ENTRY_BYTES) throw new PackError("it is too big");
				if (unpacked > SMALL && unpacked > packed * MAX_RATIO) throw new PackError("it unpacks to a suspicious size");
				const header = new DataView(await file.slice(offset, offset + 30).arrayBuffer());
				if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50) throw new PackError("the zip is damaged");
				const from = offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
				const data = new Uint8Array(await file.slice(from, from + packed).arrayBuffer());
				if (method === 0) {
					if (data.length !== unpacked) throw new PackError("the zip is damaged");
					return data;
				}
				return inflate(data, unpacked);
			},
		});
	}
	return entries;
}
