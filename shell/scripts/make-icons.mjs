// Builds every icon the app uses from assets/icon-source.webp.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const shell = path.resolve(here, "..");
const web = path.resolve(shell, "../apps/web");
// sharp is already installed for the web app; don't ship a second copy.
const sharp = createRequire(path.join(web, "package.json"))("sharp");

const source = path.join(shell, "assets/icon-source.webp");
// Square crop around the artwork (the source has a wide transparent margin).
const crop = { left: 91, top: 99, width: 1070, height: 1070 };

const render = (size) =>
	sharp(source)
		.extract(crop)
		.resize(size, size, { kernel: "lanczos3" })
		.png({ compressionLevel: 9 })
		.toBuffer();

function buildIco(images) {
	const header = Buffer.alloc(6 + images.length * 16);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(images.length, 4);
	let offset = header.length;
	images.forEach(({ size, data }, index) => {
		const entry = 6 + index * 16;
		header.writeUInt8(size === 256 ? 0 : size, entry);
		header.writeUInt8(size === 256 ? 0 : size, entry + 1);
		header.writeUInt16LE(1, entry + 4);
		header.writeUInt16LE(32, entry + 6);
		header.writeUInt32LE(data.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += data.length;
	});
	return Buffer.concat([header, ...images.map((image) => image.data)]);
}

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const ico = buildIco(
	await Promise.all(sizes.map(async (size) => ({ size, data: await render(size) }))),
);

/** Mac icon file: PNGs with a four-letter tag for each size. */
async function buildIcns() {
	const kinds = { icp4: 16, icp5: 32, ic11: 32, ic12: 64, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512, ic10: 1024 };
	const parts = await Promise.all(
		Object.entries(kinds).map(async ([tag, size]) => {
			const data = await render(size);
			const header = Buffer.alloc(8);
			header.write(tag, 0, "ascii");
			header.writeUInt32BE(data.length + 8, 4);
			return Buffer.concat([header, data]);
		}),
	);
	const body = Buffer.concat(parts);
	const header = Buffer.alloc(8);
	header.write("icns", 0, "ascii");
	header.writeUInt32BE(body.length + 8, 4);
	return Buffer.concat([header, body]);
}

mkdirSync(path.join(web, "public/brand"), { recursive: true });
writeFileSync(path.join(shell, "assets/icon.icns"), await buildIcns());
writeFileSync(path.join(shell, "assets/icon.ico"), ico);
writeFileSync(path.join(shell, "assets/icon.png"), await render(512));
writeFileSync(path.join(web, "public/favicon.ico"), ico);
writeFileSync(path.join(web, "public/brand/icon-64.png"), await render(64));
writeFileSync(path.join(web, "public/brand/icon-256.png"), await render(256));
console.log(`icon.ico (${sizes.join(", ")}px) and PNGs written`);
