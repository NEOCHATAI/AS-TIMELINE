// Tests run outside the bundler, which normally starts the engine's WebAssembly.
import { mock } from "bun:test";
import { readFileSync } from "node:fs";

const folder = new URL(".", import.meta.resolve("opencut-wasm"));
const engine = await import(new URL("opencut_wasm_bg.js", folder).href);
const { instance } = await WebAssembly.instantiate(readFileSync(new URL("opencut_wasm_bg.wasm", folder)), {
	"./opencut_wasm_bg.js": engine,
});
engine.__wbg_set_wasm(instance.exports);
(instance.exports.__wbindgen_start as () => void)();
mock.module("opencut-wasm", () => engine);
