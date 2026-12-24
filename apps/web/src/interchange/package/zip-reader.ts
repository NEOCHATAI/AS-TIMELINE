// Opens a zip by its index and hands out files as slices of it, so nothing is
// read until it is needed. Everything in the index is checked first.

import { ExchangeError } from "../types";
import { crc32 } from "./crc32";

export interface ZipEntry {
	/** Forward slashes, no leading slash, no "..". */
	path: string;
	size: number;
	/** The file, still on disk when it was stored uncompressed. */
	open(args?: { type?: string }): Promise<Blob>;
	/** Reads the whole file and checks it is intact. For small files. */
	text(): Promise<string>;
}

const MAX_ENTRIES = 100_000;
const MAX_INDEX_BYTES = 64 * 1024 * 1024;
const MAX_TEXT_BYTES = 256 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 4 * 1024 * 1024 * 1024;
const LIMIT_32 = 0xffffffff;
const LIMIT_16 = 0xffff;

const damaged = () => new ExchangeError("This file is damaged or was not copied completely.");

/** The path if it stays inside the zip, otherwise null. */
export function safePath(raw: string): string | null {
	const path = raw.replaceAll("\\", "/");
	if (path.startsWith("/") || /^[a-z]:/i.test(path) || path.includes("\0")) return null;
	const parts = path.split("/").filter((part) => part && part !== ".");
	return parts.length === 0 || parts.includes("..") ? null : parts.join("/");
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer());

function readWide(view: DataView, at: number): number {
	const value = view.getBigUint64(at, true);
	if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw damaged();
	return Number(value);
}

export async function isZip(file: Blob): Promise<boolean> {
	if (file.size < 22) return false;
	const view = await viewOf(file.slice(0, 4));
	return [0x04034b50, 0x06054b50].includes(view.getUint32(0, true));
}

async function findIndex(file: Blob): Promise<{ start: number; size: number; count: number }> {
	const tailStart = Math.max(0, file.size - 65_557);
	const tail = await viewOf(file.slice(tailStart));
	let end = tail.byteLength - 22;
	while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw damaged();
	const index = {
		count: tail.getUint16(end + 10, true),
		size: tail.getUint32(end + 12, true),
		start: tail.getUint32(end + 16, true),
	};
	if (index.count !== LIMIT_16 && index.size !== LIMIT_32 && index.start !== LIMIT_32) return index;
	const locator = end - 20;
	if (locator < 0 || tail.getUint32(locator, true) !== 0x07064b50) return index;
	const recordStart = readWide(tail, locator + 8);
	const record = await viewOf(file.slice(recordStart, recordStart + 56));
	if (record.byteLength < 56 || record.getUint32(0, true) !== 0x06064b50) throw damaged();
	return {
		count: readWide(record, 32),
		size: readWide(record, 40),
		start: readWide(record, 48),
	};
}

/** Large sizes and offsets, which ZIP64 keeps in an extra field. */
function widen({
	view,
	from,
	to,
	values,
}: {
	view: DataView;
	from: number;
	to: number;
	values: number[];
}): number[] {
	if (!values.includes(LIMIT_32)) return values;
	for (let at = from; at + 4 <= to; ) {
		const id = view.getUint16(at, true);
		const length = view.getUint16(at + 2, true);
		if (id === 1) {
			let next = at + 4;
			const end = Math.min(to, next + length);
			return values.map((value) => {
				if (value !== LIMIT_32) return value;
				if (next + 8 > end) throw damaged();
				next += 8;
				return readWide(view, next - 8);
			});
		}
		at += 4 + length;
	}
	return values;
}

async function inflate({ packed, size, type }: { packed: Blob; size: number; type?: string }): Promise<Blob> {
	if (size > MAX_UNPACKED_BYTES) throw new ExchangeError("A file inside is too big to unpack.");
	let length = 0;
	const counted = packed
		.stream()
		.pipeThrough(new DecompressionStream("deflate-raw"))
		.pipeThrough(
			new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
				transform(chunk, controller) {
					length += chunk.length;
					// Stops a zip bomb as soon as it passes the size it admitted to.
					if (length > size) controller.error(damaged());
					else controller.enqueue(chunk);
				},
			}),
		);
	try {
		const blob = await new Response(counted).blob();
		if (blob.size !== size) throw damaged();
		return blob.slice(0, blob.size, type);
	} catch (error) {
		throw error instanceof ExchangeError ? error : damaged();
	}
}

export async function openZip(file: Blob): Promise<ZipEntry[]> {
	const { start, size, count } = await findIndex(file);
	if (count > MAX_ENTRIES || size > MAX_INDEX_BYTES || start + size > file.size) throw damaged();
	const view = await viewOf(file.slice(start, start + size));
	const entries: ZipEntry[] = [];
	const seen = new Set<string>();
	let at = 0;
	for (let index = 0; index < count; index++) {
		if (at + 46 > view.byteLength || view.getUint32(at, true) !== 0x02014b50) throw damaged();
		const flags = view.getUint16(at + 8, true);
		const method = view.getUint16(at + 10, true);
		const crc = view.getUint32(at + 16, true);
		const nameLength = view.getUint16(at + 28, true);
		const extraLength = view.getUint16(at + 30, true);
		const commentLength = view.getUint16(at + 32, true);
		const extraStart = at + 46 + nameLength;
		if (extraStart + extraLength + commentLength > view.byteLength) throw damaged();
		const [unpackedSize, packedSize, offset] = widen({
			view,
			from: extraStart,
			to: extraStart + extraLength,
			values: [
				view.getUint32(at + 24, true),
				view.getUint32(at + 20, true),
				view.getUint32(at + 42, true),
			],
		});
		const raw = new TextDecoder().decode(new Uint8Array(view.buffer, at + 46, nameLength));
		at = extraStart + extraLength + commentLength;
		const path = safePath(raw);
		if (!path || raw.endsWith("/") || seen.has(path)) continue;
		seen.add(path);

		const open: ZipEntry["open"] = async ({ type } = {}) => {
			if (flags & 1) throw new ExchangeError("This file is locked with a password.");
			if (method !== 0 && method !== 8) throw new ExchangeError("This file is packed in a way this app can't read.");
			const header = await viewOf(file.slice(offset, offset + 30));
			if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50) throw damaged();
			const from = offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
			if (from + packedSize > file.size) throw damaged();
			const packed = file.slice(from, from + packedSize, type);
			if (method === 8) return inflate({ packed, size: unpackedSize, type });
			if (packedSize !== unpackedSize) throw damaged();
			return packed;
		};
		entries.push({
			path,
			size: unpackedSize,
			open,
			async text() {
				if (unpackedSize > MAX_TEXT_BYTES) throw damaged();
				const bytes = await bytesOf(await open());
				if (crc32(bytes) !== crc) throw damaged();
				return new TextDecoder().decode(bytes);
			},
		});
	}
	return entries;
}
