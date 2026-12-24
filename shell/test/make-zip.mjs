// Writes a small zip for the pack tests.

import { deflateRawSync } from "node:zlib";

export function makeZip(files) {
	const parts = [];
	const index = [];
	let offset = 0;
	for (const [name, content] of Object.entries(files)) {
		const raw = Buffer.from(content);
		const packed = deflateRawSync(raw);
		const label = Buffer.from(name);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(8, 8);
		local.writeUInt32LE(packed.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(label.length, 26);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(8, 10);
		central.writeUInt32LE(packed.length, 20);
		central.writeUInt32LE(raw.length, 24);
		central.writeUInt16LE(label.length, 28);
		central.writeUInt32LE(offset, 42);
		parts.push(local, label, packed);
		index.push(central, label);
		offset += 30 + label.length + packed.length;
	}
	const directory = Buffer.concat(index);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(index.length / 2, 8);
	end.writeUInt16LE(index.length / 2, 10);
	end.writeUInt32LE(directory.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...parts, directory, end]);
}
