// Checks masks, track mattes and motion blur on the graphics card against
// pictures where the right answer is known.
//
//   node test/lab/compositing-lab.mjs

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const own = path.join(homedir(), ".bun/bin/bun.exe");
execFileSync(existsSync(own) ? own : "bun", [path.join(here, "build-compositing-lab.ts"), path.resolve(here, "../../../../.cache/compositing-lab")], {
	cwd: path.resolve(here, "../../../apps/web"),
	stdio: "inherit",
});

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const app = await _electron.launch({
	executablePath: createRequire(import.meta.url)("electron"),
	args: ["--disable-features=CalculateNativeWinOcclusion", path.join(here, "main.cjs"), "compositing.html"],
	env,
});
let failed = 0;
try {
	const page = await app.firstWindow();
	page.on("console", (message) => message.type() === "error" && console.log("page:", message.text().slice(0, 900)));
	page.on("pageerror", (error) => console.log("page:", String(error)));
	await page.waitForFunction(() => Boolean(window.compositingLab), null, { timeout: 30_000 });
	for (const { name, isOk, detail } of await page.evaluate(() => window.compositingLab())) {
		if (!isOk) failed++;
		console.log(`${isOk ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
	}
} finally {
	await app.close();
}
console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
