// Writes a zip piece by piece, so a project with hours of video never has to
// fit in memory. Files are stored as they are: video doesn't compress. Sizes
// past 4 GB use ZIP64, which Windows, macOS and other editors all read.

import { crc32 } from "./crc32";

export interface ByteSink {
	write(chunk: Uint8Array<ArrayBuffer>): Promise<void> | void;
	/**
	 * Overwrites bytes already written. With it, each file's checksum goes in
	 * front of the file, where every unzip tool finds it.
	 */
	patch?(args: { position: number; bytes: Uint8Array<ArrayBuffer> }): Promise<void> | void;
}

export interface ZipWriter {
	add(args: {
		name: string;
		data: Blob | string;
		modified?: Date;
		signal?: AbortSignal;
		onBytes?: (count: number) => void;
	}): Promise<void>;
	finish(): Promise<{ size: number }>;
}

interface WrittenEntry {
	name: Uint8Array;
	crc: number;
	size: number;
	offset: number;
	flags: number;
	time: number;
	date: number;
}

const UTF8_NAMES = 0x0800;
const SIZES_FOLLOW = 0x0008;
const LIMIT_32 = 0xffffffff;
const LIMIT_16 = 0xffff;
const CRC_POSITION = 14;

/** Little-endian fields, given as [byte count, value]. */
function pack(fields: Array<[2 | 4 | 8, number]>): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(fields.reduce((sum, [size]) => sum + size, 0));
	const view = new DataView(bytes.buffer);
	let at = 0;
	for (const [size, value] of fields) {
		if (size === 2) view.setUint16(at, value, true);
		else if (size === 4) view.setUint32(at, value, true);
		else view.setBigUint64(at, BigInt(value), true);
		at += size;
	}
	return bytes;
}

function dosTime(date: Date): { time: number; date: number } {
	const year = Math.min(2107, Math.max(1980, date.getFullYear()));
	return {
		time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
		date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
	};
}

export function createZipWriter({
	sink,
	zip64From = LIMIT_32,
}: {
	sink: ByteSink;
	/** Lowered in tests, to check big files without writing one. */
	zip64From?: number;
}): ZipWriter {
	const entries: WrittenEntry[] = [];
	let position = 0;
	const write = async (chunk: Uint8Array<ArrayBuffer>) => {
		await sink.write(chunk);
		position += chunk.length;
	};
	const isBig = (value: number) => value >= zip64From;

	return {
		async add({ name, data, modified = new Date(), signal, onBytes }) {
			const blob = typeof data === "string" ? new Blob([data]) : data;
			const encodedName = new TextEncoder().encode(name);
			const { size } = blob;
			const offset = position;
			const canPatch = sink.patch !== undefined;
			const flags = UTF8_NAMES | (canPatch ? 0 : SIZES_FOLLOW);
			const { time, date } = dosTime(modified);
			const big = isBig(size);
			const shown = canPatch ? size : 0;
			const extra = big ? pack([[2, 1], [2, 16], [8, shown], [8, shown]]) : new Uint8Array(0);
			await write(
				pack([
					[4, 0x04034b50],
					[2, big ? 45 : 20],
					[2, flags],
					[2, 0],
					[2, time],
					[2, date],
					[4, 0],
					[4, big ? LIMIT_32 : shown],
					[4, big ? LIMIT_32 : shown],
					[2, encodedName.length],
					[2, extra.length],
				]),
			);
			await write(encodedName);
			if (extra.length > 0) await write(extra);

			let crc = 0;
			let written = 0;
			const reader = blob.stream().getReader();
			try {
				for (;;) {
					signal?.throwIfAborted();
					const { done, value } = await reader.read();
					if (done) break;
					crc = crc32(value, crc);
					written += value.length;
					await write(value);
					onBytes?.(value.length);
				}
			} finally {
				reader.releaseLock();
			}
			if (written !== size) throw new Error(`"${name}" changed while it was being copied.`);

			if (canPatch) {
				await sink.patch?.({ position: offset + CRC_POSITION, bytes: pack([[4, crc]]) });
			} else {
				const width = big ? 8 : 4;
				await write(pack([[4, 0x08074b50], [4, crc], [width, size], [width, size]]));
			}
			entries.push({ name: encodedName, crc, size, offset, flags, time, date });
		},

		async finish() {
			const start = position;
			for (const { name, crc, size, offset, flags, time, date } of entries) {
				const bigSize = isBig(size);
				const bigOffset = isBig(offset);
				const wide: Array<[8, number]> = [
					...(bigSize ? ([[8, size], [8, size]] as Array<[8, number]>) : []),
					...(bigOffset ? ([[8, offset]] as Array<[8, number]>) : []),
				];
				const extra =
					wide.length > 0 ? pack([[2, 1], [2, wide.length * 8], ...wide]) : new Uint8Array(0);
				const version = wide.length > 0 ? 45 : 20;
				await write(
					pack([
						[4, 0x02014b50],
						[2, version],
						[2, version],
						[2, flags],
						[2, 0],
						[2, time],
						[2, date],
						[4, crc],
						[4, bigSize ? LIMIT_32 : size],
						[4, bigSize ? LIMIT_32 : size],
						[2, name.length],
						[2, extra.length],
						[2, 0],
						[2, 0],
						[2, 0],
						[4, 0],
						[4, bigOffset ? LIMIT_32 : offset],
					]),
				);
				await write(name as Uint8Array<ArrayBuffer>);
				if (extra.length > 0) await write(extra);
			}
			const size = position - start;
			const count = entries.length;
			const needs64 = count >= LIMIT_16 || isBig(size) || isBig(start);
			if (needs64) {
				const recordStart = position;
				await write(
					pack([
						[4, 0x06064b50],
						[8, 44],
						[2, 45],
						[2, 45],
						[4, 0],
						[4, 0],
						[8, count],
						[8, count],
						[8, size],
						[8, start],
					]),
				);
				await write(pack([[4, 0x07064b50], [4, 0], [8, recordStart], [4, 1]]));
			}
			await write(
				pack([
					[4, 0x06054b50],
					[2, 0],
					[2, 0],
					[2, needs64 ? LIMIT_16 : count],
					[2, needs64 ? LIMIT_16 : count],
					[4, needs64 ? LIMIT_32 : size],
					[4, needs64 ? LIMIT_32 : start],
					[2, 0],
				]),
			);
			return { size: position };
		},
	};
}
