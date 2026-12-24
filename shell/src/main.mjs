// AS: TIMELINE desktop shell.

import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, Notification, protocol, session, shell, systemPreferences } from "electron";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAgentHost } from "./agent-host.mjs";
import { resolveDataDir } from "./config.mjs";
import { createExportFiles, SAVED_TYPES } from "./export-files.mjs";
import { isMicrophoneRequest, mayRequest, mayUse, MICROPHONE_SETTINGS } from "./permissions.mjs";
import { createSpeechHost } from "./speech.mjs";
import { createStock } from "./stock.mjs";
import { isFileUrl, isSearchUrl } from "./stock-rules.mjs";
import { APP_ORIGIN, createWebHandler, isAllowedRemote } from "./web-protocol.mjs";

const APP_TITLE = "AS: TIMELINE";
const here = path.dirname(fileURLToPath(import.meta.url));
const shellRoot = path.resolve(here, "..");
const packagedWeb = path.join(shellRoot, "web");
const webRoot = existsSync(packagedWeb) ? packagedWeb : path.resolve(shellRoot, "../apps/web/out");

// Everything the app writes (projects, imported media, caches) goes here.
const dataDir = resolveDataDir();
mkdirSync(dataDir, { recursive: true });
app.setPath("userData", dataDir);
app.setAppUserModelId("app.astimeline.desktop");

protocol.registerSchemesAsPrivileged([
	{
		scheme: "astimeline",
		privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true },
	},
]);

let window = null;
const importTokens = new Map();
const exportFiles = createExportFiles();
let lastExportFolder = null;
const safeFileName = (name) => String(name).replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").trim().slice(0, 120) || "video";
const agentHost = createAgentHost({
	exportFiles,
	dataDir,
	getWindow: () => (window && !window.isDestroyed() ? window : null),
	importTokens,
});

const isAppUrl = (url) => url.startsWith(`${APP_ORIGIN}/`);

const isMac = process.platform === "darwin";
const TITLE_BAR = {
	light: { color: "#00000000", symbolColor: "#1d1d1f", height: 48 },
	dark: { color: "#00000000", symbolColor: "#f5f5f7", height: 48 },
};

/** Windows needs no menu bar. A Mac does: without it, copy, paste and quit stop working. */
function setMenu() {
	if (!isMac) return Menu.setApplicationMenu(null);
	Menu.setApplicationMenu(
		Menu.buildFromTemplate([
			{
				label: APP_TITLE,
				submenu: [{ role: "about" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }],
			},
			{ role: "editMenu" },
			{ label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "togglefullscreen" }] },
		]),
	);
}

/** Someone asked to close the window and the page may still be saving. */
let isClosing = false;

function createWindow() {
	window = new BrowserWindow({
		width: 1600,
		height: 960,
		minWidth: 1100,
		minHeight: 700,
		title: APP_TITLE,
		icon: path.join(shellRoot, "assets", process.platform === "win32" ? "icon.ico" : "icon.png"),
		backgroundColor: nativeTheme.shouldUseDarkColors ? "#0b0c0f" : "#e9edf3",
		show: false,
		titleBarStyle: isMac ? "hiddenInset" : "hidden",
		titleBarOverlay: isMac ? { height: TITLE_BAR.light.height } : TITLE_BAR[nativeTheme.shouldUseDarkColors ? "dark" : "light"],
		...(isMac ? { trafficLightPosition: { x: 18, y: 17 } } : {}),
		webPreferences: {
			preload: path.join(here, "preload.cjs"),
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false,
			spellcheck: false,
			// Agents edit and export while the window is behind other apps.
			backgroundThrottling: false,
		},
	});

	window.once("ready-to-show", () => {
		if (process.env.AS_TIMELINE_NO_FOCUS) window.showInactive();
		else {
			window.maximize();
			window.show();
		}
	});
	window.on("page-title-updated", (event) => event.preventDefault());
	// Comes before the page is asked, for closing but not for reloading.
	window.on("close", () => {
		isClosing = true;
	});
	window.on("closed", () => {
		isClosing = false;
		agentHost.setRendererReady(false);
		window = null;
	});

	const contents = window.webContents;
	contents.on("did-start-navigation", (details) => {
		// A full page load drops the agent listener until the page says ready.
		// Blocked navigations (a file dropped on the window) load nothing.
		if (details.isMainFrame && !details.isSameDocument && isAppUrl(details.url)) {
			agentHost.setRendererReady(false);
		}
	});
	contents.on("render-process-gone", (_event, details) => {
		console.error("Editor page stopped:", details.reason, details.exitCode);
		agentHost.setRendererReady(false);
		if (details.reason !== "clean-exit" && window && !window.isDestroyed()) {
			window.loadURL(`${APP_ORIGIN}/projects/`);
		}
	});
	contents.on("will-navigate", (event, url) => {
		if (!isAppUrl(url)) event.preventDefault();
	});
	contents.setWindowOpenHandler(({ url }) => {
		if (url.startsWith("https://")) shell.openExternal(url);
		return { action: "deny" };
	});

	window.loadURL(`${APP_ORIGIN}/projects/`);
}

function registerIpc() {
	const fromApp = (event) => isAppUrl(event.senderFrame?.url ?? "");

	ipcMain.on("agent:ready", (event) => fromApp(event) && agentHost.setRendererReady(true));
	ipcMain.on("agent:received", (event, id) => fromApp(event) && agentHost.handleReceived(id));
	ipcMain.on("agent:response", (event, response) => fromApp(event) && agentHost.handleResponse(response));
	ipcMain.on("window:appearance", (event, dark) => {
		if (fromApp(event) && !isMac) window?.setTitleBarOverlay(dark ? TITLE_BAR.dark : TITLE_BAR.light);
	});
	ipcMain.handle("agent:get-state", (event) => (fromApp(event) ? agentHost.getState() : null));
	ipcMain.handle("agent:set-enabled", (event, enabled) => (fromApp(event) ? agentHost.setEnabled(enabled) : null));

	// The page has saved: go on with what it held up. False means it was a reload.
	ipcMain.handle("window:saved", (event) => {
		if (!fromApp(event) || !isClosing) return false;
		window?.close();
		return true;
	});

	// Only files this window exported can be revealed.
	const finished = new Set();
	const forApp = (channel, run) =>
		ipcMain.handle(channel, (event, ...args) => {
			if (!fromApp(event)) throw new Error("Not allowed.");
			return run(...args);
		});
	forApp("chat:write", (message) => agentHost.writeMessage(message));
	forApp("chat:withdraw", (id) => agentHost.withdrawMessage(id));
	forApp("chat:stop", () => agentHost.stopTurn());
	forApp("export:begin", async ({ name, extension }) => {
		if (!Object.hasOwn(SAVED_TYPES, extension)) throw new Error("Unknown file type.");
		const { canceled, filePath } = await dialog.showSaveDialog(window, {
			title: "Export",
			defaultPath: path.join(lastExportFolder ?? app.getPath("videos"), `${safeFileName(name)}.${extension}`),
			filters: [{ name: SAVED_TYPES[extension], extensions: [extension] }],
		});
		if (canceled || !filePath) return null;
		lastExportFolder = path.dirname(filePath);
		return { token: await exportFiles.begin(filePath), path: filePath };
	});
	forApp("export:write", (token, chunk, position) => exportFiles.write(token, chunk, position));
	forApp("export:finish", async (token) => {
		const file = await exportFiles.finish(token);
		finished.add(file.path);
		if (window && !window.isFocused()) {
			window.flashFrame(true);
			new Notification({ title: "Export finished", body: path.basename(file.path) }).on("click", () => shell.showItemInFolder(file.path)).show();
		}
		return file;
	});
	forApp("export:discard", (token) => exportFiles.discard(token));
	// Why the microphone doesn't open: the page can't see the system's own switch.
	forApp("microphone:status", () => (process.platform in MICROPHONE_SETTINGS ? systemPreferences.getMediaAccessStatus("microphone") : "unknown"));
	forApp("microphone:open-settings", async () => {
		const page = MICROPHONE_SETTINGS[process.platform];
		if (page) await shell.openExternal(page);
	});

	const stock = createStock({
		request: createStockRequest(),
		folder: path.join(dataDir, "stock-downloads"),
		importTokens,
		sendProgress: (progress) => window?.webContents.send("stock:progress", progress),
	});
	forApp("stock:search", (query) => stock.search(query));
	forApp("stock:picture", (url) => stock.picture(url));
	forApp("stock:download", (file) => stock.download(file));
	forApp("stock:cancel", (id) => stock.cancel(id));
	forApp("stock:release", (token) => stock.release(token));

	const speech = createSpeechHost({ sendProgress: (share) => window?.webContents.send("speech:progress", share) });
	forApp("speech:voices", () => speech.voices());
	forApp("speech:speak", (job) => speech.speak(job));
	forApp("speech:stop", () => speech.stop());

	ipcMain.on("export:progress", (event, share) => {
		if (fromApp(event)) window?.setProgressBar(typeof share === "number" ? Math.min(1, Math.max(0, share)) : -1);
	});
	ipcMain.on("export:reveal", (event, file) => {
		if (fromApp(event) && finished.has(file)) shell.showItemInFolder(file);
	});
}

/** Stock media has a session of its own: kept in memory, and closed to every other site. */
function createStockRequest() {
	const current = session.fromPartition("stock-media");
	current.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
	current.setPermissionCheckHandler(() => false);
	current.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !isFileUrl(details.url) && !isSearchUrl(details.url) }));
	return (options) => net.request({ ...options, session: current });
}

function lockDownSession() {
	const current = session.defaultSession;
	current.setPermissionRequestHandler((_contents, permission, callback, details) => {
		if (!mayRequest(permission, details)) return callback(false);
		// A Mac asks the person itself, once, and remembers the answer.
		if (!isMac || !isMicrophoneRequest(permission, details)) return callback(true);
		systemPreferences.askForMediaAccess("microphone").then(callback, () => callback(false));
	});
	current.setPermissionCheckHandler((_contents, permission, origin, details) => mayUse(permission, origin, details));
	current.webRequest.onBeforeRequest(
		{ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
		(details, callback) => callback({ cancel: !isAllowedRemote(details.url) }),
	);
	// Manual exports from the Export button open a save dialog in Videos.
	current.on("will-download", (_event, item) => {
		item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("videos"), item.getFilename()) });
	});
}

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", () => {
		if (!window) return;
		if (window.isMinimized()) window.restore();
		window.focus();
	});

	app.whenReady().then(() => {
		setMenu();
		// From source only: show a running dev server instead of the built bundle.
		const devServer = app.isPackaged ? null : (process.env.AS_TIMELINE_DEV_URL ?? null);
		protocol.handle("astimeline", createWebHandler({ root: webRoot, importTokens, devServer }));
		lockDownSession();
		registerIpc();
		agentHost.start();
		createWindow();
	});

	app.on("child-process-gone", (_event, { type, name, reason, exitCode }) => {
		if (reason !== "clean-exit" && reason !== "killed") console.error(`${name ?? type} process stopped:`, reason, exitCode);
	});
	app.on("window-all-closed", () => app.quit());
	app.on("will-quit", () => agentHost.stop());
}
