// For the end-to-end tests and for scripts run from the developer tools.

import { EditorCore } from "@/core";
import type { ByteSink } from "../package/zip-writer";
import { importTimeline } from "../import";
import { exportOpenTimeline, saveTimeline, saveTimelineWithMedia } from "./export-project";
import { applyImport, findMedia, listOffline, relinkOffline } from "./import-project";
import { importProjectFile, saveProjectFile, writeOpenProject } from "./project-file";

/** The open project as a .astimeline file in memory, for small projects. */
async function packOpenProject(name: string): Promise<File> {
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	const sink: ByteSink = { write: (chunk) => void chunks.push(chunk) };
	await writeOpenProject({ sink });
	return new File(chunks, name);
}

export function installInterchangeHook(): void {
	Object.assign(window, {
		__asTimelineInterchange: {
			editor: () => EditorCore.getInstance(),
			exportOpenTimeline,
			saveTimeline,
			saveTimelineWithMedia,
			importTimeline,
			findMedia,
			applyImport,
			listOffline,
			relinkOffline,
			packOpenProject,
			saveProjectFile,
			importProjectFile,
		},
	});
}
