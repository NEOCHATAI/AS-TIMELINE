// CRC-32 as zip files use it, four bytes at a time for big videos.

const TABLES = (() => {
	const tables = Array.from({ length: 4 }, () => new Uint32Array(256));
	for (let value = 0; value < 256; value++) {
		let crc = value;
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
		tables[0][value] = crc >>> 0;
	}
	for (let table = 1; table < 4; table++) {
		for (let value = 0; value < 256; value++) {
			const previous = tables[table - 1][value];
			tables[table][value] = ((previous >>> 8) ^ tables[0][previous & 0xff]) >>> 0;
		}
	}
	return tables;
})();

/** Pass the result back in as `previous` to carry on with the next chunk. */
export function crc32(data: Uint8Array, previous = 0): number {
	const [t0, t1, t2, t3] = TABLES;
	let crc = ~previous;
	let at = 0;
	for (const end = data.length - 3; at < end; at += 4) {
		crc ^= data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24);
		crc = t3[crc & 0xff] ^ t2[(crc >>> 8) & 0xff] ^ t1[(crc >>> 16) & 0xff] ^ t0[crc >>> 24];
	}
	for (; at < data.length; at++) crc = (crc >>> 8) ^ t0[(crc ^ data[at]) & 0xff];
	return ~crc >>> 0;
}
