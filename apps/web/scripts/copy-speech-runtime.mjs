// Copies the engines behind auto captions (ONNX runtime) and Lottie animations
// (ThorVG) into public/, so the app never executes code fetched from a CDN.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(web, "package.json"));

function copy({ dist, folder, files }) {
	const target = path.join(web, "public", folder);
	mkdirSync(target, { recursive: true });
	for (const file of files) copyFileSync(path.join(dist, file), path.join(target, file));
}

copy({
	dist: path.dirname(require.resolve("@huggingface/transformers")),
	folder: "ort",
	files: ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"],
});
copy({
	dist: path.join(web, "node_modules/@lottiefiles/dotlottie-web/dist"),
	folder: "lottie",
	files: ["dotlottie-player.simd.wasm"],
});
