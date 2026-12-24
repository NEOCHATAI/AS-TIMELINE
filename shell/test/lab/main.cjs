// A bare, hidden window that loads the shader lab bundle.
const { app, BrowserWindow } = require("electron");
const path = require("node:path");

app.whenReady().then(() => {
	const window = new BrowserWindow({
		show: false,
		width: 960,
		height: 540,
		// webSecurity is off so the sheet can read a photo from disk without tainting the canvas.
		webPreferences: { contextIsolation: false, nodeIntegration: false, webSecurity: false },
	});
	window.loadFile(path.join(__dirname, process.argv.at(-1).endsWith(".html") ? process.argv.at(-1) : "lab.html"));
});
app.on("window-all-closed", () => app.quit());
