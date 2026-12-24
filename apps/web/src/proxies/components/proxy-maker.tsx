"use client";

import { useEffect } from "react";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import { storageService } from "@/services/storage/service";
import { wantsProxy } from "../choose";
import { makeProxy } from "../make";
import { useProxies } from "../store";

/** Not tried again until the app restarts. */
const failed = new WeakSet<File>();

/** One at a time: a copy that was stopped has to be off the disk before the next one starts. */
let last: Promise<void> = Promise.resolve();

interface Job {
	editor: EditorCore;
	projectId: string;
	mediaId: string;
	file: File;
	signal: AbortSignal;
	onProgress: (share: number) => void;
}

async function makeAndKeep({ editor, projectId, mediaId, file, signal, onProgress }: Job): Promise<void> {
	signal.throwIfAborted();
	const place = await storageService.openProxyFile({ projectId, id: mediaId });
	try {
		await makeProxy({ file, stream: place.stream, signal, onProgress });
		await editor.media.setProxy({ mediaId, proxy: await place.read() });
	} catch (error) {
		await place.remove().catch(() => {});
		throw error;
	}
}

/** Makes the light copies that are missing, one after the other, while the person edits. */
export function ProxyMaker() {
	const editor = useEditor();
	const mode = useProxies((state) => state.mode);
	const projectId = useEditor((e) => e.project.getActiveOrNull()?.metadata.id);
	const assets = useEditor((e) => e.media.getAssets());
	const waiting = assets.filter((asset) => !asset.proxy && !failed.has(asset.file) && wantsProxy({ asset, mode }));
	const next = waiting.at(0);
	const [mediaId, file, left] = [next?.id, next?.file, waiting.length];

	useEffect(() => {
		useProxies.setState({ left });
	}, [left]);

	useEffect(() => {
		if (!projectId || !mediaId || !file) return;
		const controller = new AbortController();
		const { signal } = controller;
		const onProgress = (share: number) => !signal.aborted && useProxies.setState({ work: { mediaId, share } });
		onProgress(0);
		last = last
			.then(() => makeAndKeep({ editor, projectId, mediaId, file, signal, onProgress }))
			.catch((error) => {
				if (signal.aborted) return;
				failed.add(file);
				console.warn("No light copy of this video:", error);
			})
			.finally(() => !signal.aborted && useProxies.setState({ work: null }));
		return () => {
			controller.abort();
			useProxies.setState({ work: null });
		};
	}, [editor, projectId, mediaId, file]);

	return null;
}
