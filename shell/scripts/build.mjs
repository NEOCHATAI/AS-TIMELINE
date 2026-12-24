// Builds the desktop app.
//
//   node scripts/build.mjs                    this computer's own copy, in <project>/release
//   node scripts/build.mjs --public           a copy for anyone, in dist/ (what releases use)
//   node scripts/build.mjs --public --installer   also an installer and a zip
//
//   --skip-web      reuse the existing web bundle
//   --shortcut      put a desktop shortcut (Windows)
//   --arch=arm64    another processor (default: this computer's)
//
// The app is always built for the system this runs on: a Mac app has to be
// packed on a Mac. .github/workflows/release.yml builds both.
//
// AS_TIMELINE_BUILD_OUT packages into another folder, to try a build while the
// installed app is open.

import { execFileSync, execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";

const shell = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(shell, "..");
const project = path.resolve(repo, "..");
const web = path.join(repo, "apps/web");
const stage = path.join(shell, ".stage");
const NAME = "AS TIMELINE"; // Windows file names can't contain ":".
const APP_ID = "app.astimeline.desktop";

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const isPublic = has("--public");
const { platform } = process;
const arch = args.find((arg) => arg.startsWith("--arch="))?.slice(7) ?? process.arch;
const release = path.join(project, "release");
const out = process.env.AS_TIMELINE_BUILD_OUT ?? (isPublic ? path.join(repo, "dist") : release);
const cache = isPublic ? path.join(repo, ".cache") : path.join(project, ".cache");

const executableIn = (folder) =>
	platform === "darwin"
		? path.join(folder, `${NAME}.app`, "Contents/MacOS", NAME)
		: path.join(folder, platform === "win32" ? `${NAME}.exe` : NAME);

const temp = path.join(cache, "tmp");
mkdirSync(temp, { recursive: true });
Object.assign(process.env, {
	NEXT_TELEMETRY_DISABLED: "1",
	TEMP: temp,
	TMP: temp,
	ELECTRON_BUILDER_CACHE: path.join(cache, "electron-builder"),
});

if (isPublic) delete process.env.AS_TIMELINE_TEST;
if (!has("--skip-web")) execSync("bun run build", { cwd: web, stdio: "inherit" });
execFileSync(process.execPath, [path.join(shell, "scripts/make-icons.mjs")], { stdio: "inherit" });

rmSync(stage, { recursive: true, force: true });
for (const folder of ["agent", "assets"]) mkdirSync(path.join(stage, folder), { recursive: true });

const appPath = executableIn(path.join(release, `${NAME}-${platform}-${arch}`));
if (!isPublic) {
	// This computer's copy keeps its projects beside the app, not on the system
	// drive. A public copy has no such file and uses the person's own app folder.
	const settings = { dataDir: process.env.AS_TIMELINE_DATA ?? path.join(project, "data"), appPath };
	const file = path.join(shell, "app-config.json");
	writeFileSync(file, `${JSON.stringify(settings, null, "\t")}\n`);
	cpSync(file, path.join(stage, "app-config.json"));
}

const { name, productName, version, description, type, main, author } = JSON.parse(readFileSync(path.join(shell, "package.json"), "utf8"));
writeFileSync(path.join(stage, "package.json"), JSON.stringify({ name, productName, version, description, author, type, main }, null, 2));
cpSync(path.join(shell, "src"), path.join(stage, "src"), { recursive: true });
for (const file of ["manifest.mjs", "workflows.mjs", "launch.mjs", "connect.mjs"]) {
	cpSync(path.join(shell, "agent", file), path.join(stage, "agent", file));
}
// A file that is missing here stops the app before it can say so.
for (const folder of ["src", "agent"]) {
	for (const file of readdirSync(path.join(stage, folder)).filter((name) => /\.[cm]js$/.test(name))) {
		const code = readFileSync(path.join(stage, folder, file), "utf8");
		for (const [, wanted] of code.matchAll(/(?:from\s+|import\s+|import\(|require\()"([^"]+)"/g)) {
			const isThere = wanted.startsWith(".") ? existsSync(path.join(stage, folder, wanted)) : wanted === "electron" || wanted.startsWith("node:");
			if (!isThere) throw new Error(`${folder}/${file} needs ${wanted}, which isn't in the package. Add it to scripts/build.mjs.`);
		}
	}
}
// What agents run: one file each with everything inside, so people need neither
// Node nor this repository. They stay outside the archive to be runnable.
for (const script of ["mcp-server", "cli"]) {
	execFileSync(
		"bun",
		["build", path.join(shell, "agent", `${script}.mjs`), "--target=node", "--format=esm", `--outfile=${path.join(stage, "agent/run", `${script}.mjs`)}`],
		{ stdio: ["ignore", "ignore", "inherit"] },
	);
}
const icon = path.join(shell, "assets", { win32: "icon.ico", darwin: "icon.icns" }[platform] ?? "icon.png");
for (const file of ["icon.ico", "icon.png"]) cpSync(path.join(shell, "assets", file), path.join(stage, "assets", file));
cpSync(path.join(web, "out"), path.join(stage, "web"), { recursive: true });
for (const file of ["LICENSE", "NOTICE.md"]) {
	if (existsSync(path.join(repo, file))) cpSync(path.join(repo, file), path.join(stage, file));
}

const electronVersion = JSON.parse(readFileSync(path.join(shell, "node_modules/electron/package.json"), "utf8")).version;
/** A virus scanner can hold a program that was just written for a moment. Then the whole step starts over. */
async function patiently(run, tries = 3) {
	for (let attempt = 1; ; attempt++) {
		try {
			return await run();
		} catch (error) {
			if (attempt === tries || !["EBUSY", "EPERM"].includes(error.code)) throw error;
			console.log(`${error.code}: something has a new file open. Trying again in 20 seconds.`);
			await new Promise((resolve) => setTimeout(resolve, 20_000));
		}
	}
}

const packaging = {
	dir: stage,
	out,
	name: NAME,
	executableName: NAME,
	platform,
	arch,
	electronVersion,
	icon,
	asar: { unpackDir: "agent/run" },
	prune: false,
	overwrite: true,
	tmpdir: temp,
	download: { cacheRoot: path.join(cache, "electron") },
	appBundleId: APP_ID,
	appCategoryType: "public.app-category.video",
	appVersion: version,
	appCopyright: "Built on OpenCut, MIT licence",
	win32metadata: { CompanyName: author, ProductName: "AS: TIMELINE", FileDescription: "AS: TIMELINE" },
	extendInfo: {
		CFBundleDisplayName: "AS: TIMELINE",
		NSHighResolutionCapable: true,
		// A Mac shows this when the microphone is used first, and stops an app without it.
		NSMicrophoneUsageDescription: "To record your voice onto the timeline when you press the microphone button.",
	},
};
const [folder] = await patiently(() => packager(packaging));
rmSync(stage, { recursive: true, force: true });

if (platform === "darwin") {
	// Apple's chips refuse unsigned programs. Without a developer certificate the
	// app gets a local signature; people allow it once in System Settings.
	const app = path.join(folder, `${NAME}.app`);
	execFileSync("codesign", ["--force", "--deep", "--sign", process.env.AS_TIMELINE_MAC_IDENTITY ?? "-", app], { stdio: "inherit" });
}
console.log(`App: ${executableIn(folder)}`);

if (has("--installer")) await makeInstallers(folder);
if (has("--shortcut") && platform === "win32") {
	execFileSync("powershell.exe", ["-NoProfile", "-File", path.join(shell, "scripts/make-shortcut.ps1"), "-Target", appPath], { stdio: "inherit" });
}

async function makeInstallers(prepackaged) {
	const { Arch, build, Platform } = await import("electron-builder");
	const [target, kinds] = {
		win32: [Platform.WINDOWS, ["nsis", "zip"]],
		darwin: [Platform.MAC, ["dmg", "zip"]],
		linux: [Platform.LINUX, ["AppImage"]],
	}[platform];
	const files = await build({
		prepackaged: platform === "darwin" ? path.join(prepackaged, `${NAME}.app`) : prepackaged,
		projectDir: shell,
		publish: "never",
		targets: target.createTarget(kinds, Arch[arch]),
		config: {
			appId: APP_ID,
			productName: NAME,
			electronVersion,
			directories: { output: path.join(out, "installers"), buildResources: path.join(shell, "assets") },
			// No version in the names: the download links in the README then always
			// lead to the newest release.
			win: { icon, artifactName: "AS-TIMELINE-Windows-portable.${ext}" },
			nsis: {
				artifactName: "AS-TIMELINE-Windows-setup.${ext}",
				differentialPackage: false,
				oneClick: false,
				perMachine: false,
				allowToChangeInstallationDirectory: true,
				deleteAppDataOnUninstall: false,
				shortcutName: "AS TIMELINE",
				uninstallDisplayName: "AS: TIMELINE",
			},
			mac: {
				icon,
				identity: null,
				category: "public.app-category.video",
				artifactName: `AS-TIMELINE-Mac-${arch === "arm64" ? "Apple-chip" : "Intel"}.\${ext}`,
			},
			linux: { icon, category: "AudioVideo", artifactName: "AS-TIMELINE-Linux.${ext}" },
		},
	});
	for (const file of files.filter((file) => !file.endsWith(".blockmap"))) console.log(`Download: ${file}`);
}
