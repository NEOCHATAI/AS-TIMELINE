// The only bridge between the sandboxed editor page and the desktop shell.
const { contextBridge, ipcRenderer } = require("electron");

function on(channel, handler) {
	const listener = (_event, payload) => handler(payload);
	ipcRenderer.on(channel, listener);
	return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("asHost", {
	agent: {
		onRequest: (handler) => on("agent:request", handler),
		received: (id) => ipcRenderer.send("agent:received", id),
		respond: (response) => ipcRenderer.send("agent:response", response),
		getState: () => ipcRenderer.invoke("agent:get-state"),
		setEnabled: (enabled) => ipcRenderer.invoke("agent:set-enabled", enabled),
		onState: (handler) => on("agent:state", handler),
		ready: () => ipcRenderer.send("agent:ready"),
		onCancel: (handler) => on("agent:cancel", handler),
	},
	chat: {
		write: (message) => ipcRenderer.invoke("chat:write", message),
		withdraw: (id) => ipcRenderer.invoke("chat:withdraw", id),
		stop: () => ipcRenderer.invoke("chat:stop"),
		onEvent: (handler) => on("chat:event", handler),
	},
	export: {
		begin: (suggestion) => ipcRenderer.invoke("export:begin", suggestion),
		write: (token, chunk, position) => ipcRenderer.invoke("export:write", token, chunk, position),
		finish: (token) => ipcRenderer.invoke("export:finish", token),
		discard: (token) => ipcRenderer.invoke("export:discard", token),
		progress: (share) => ipcRenderer.send("export:progress", share),
		reveal: (file) => ipcRenderer.send("export:reveal", file),
	},
	stock: {
		search: (query) => ipcRenderer.invoke("stock:search", query),
		picture: (url) => ipcRenderer.invoke("stock:picture", url),
		download: (file) => ipcRenderer.invoke("stock:download", file),
		cancel: (id) => ipcRenderer.invoke("stock:cancel", id),
		release: (token) => ipcRenderer.invoke("stock:release", token),
		onProgress: (handler) => on("stock:progress", handler),
	},
	speech: {
		voices: () => ipcRenderer.invoke("speech:voices"),
		speak: (job) => ipcRenderer.invoke("speech:speak", job),
		stop: () => ipcRenderer.invoke("speech:stop"),
		onProgress: (handler) => on("speech:progress", handler),
	},
	microphone: {
		status: () => ipcRenderer.invoke("microphone:status"),
		openSettings: () => ipcRenderer.invoke("microphone:open-settings"),
	},
	continueClosing: () => ipcRenderer.invoke("window:saved"),
	setAppearance: (dark) => ipcRenderer.send("window:appearance", dark),
});
