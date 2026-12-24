// Brings something from the stock library into the project: fetch, keep with
// its credit, and put it on the timeline like any other media.

import { AddTrackCommand, BatchCommand, InsertElementCommand } from "@/commands";
import type { EditorCore } from "@/core";
import { processMediaAssets } from "@/media/processing";
import type { MediaAsset } from "@/media/types";
import type { TrackType } from "@/timeline";
import { toElementDurationTicks } from "@/timeline/creation";
import type { MediaDropPlace } from "@/timeline/drag";
import { buildElementFromMedia } from "@/timeline/element-utils";
import { isTrackFree } from "@/timeline/is-track-free";
import type { MediaTime } from "@/wasm";
import { creditFor } from "./credits";
import { stockFileName } from "./file-name";
import { askStock, type DownloadProblem, stockHost } from "./host";
import { commonsPictureFiles } from "./providers/commons";
import { nasaFiles } from "./providers/nasa";
import { useStock } from "./store";
import { StockError, type StockFile, type StockItem } from "./types";

const PROBLEMS: Record<DownloadProblem, string> = {
	cancelled: "",
	offline: "The download stopped. Check your internet connection and try again.",
	"not-allowed": "This file is kept on a site that isn't allowed here.",
	"not-found": "This file is no longer there.",
	busy: "Too many downloads at once. Try again in a moment.",
	"too-big": "This file is too big.",
	"wrong-type": "This isn't a file the app can use.",
	failed: "The download didn't work. Try again.",
};

/** With these the next, usually smaller, copy may still work. */
const TRY_NEXT: readonly DownloadProblem[] = ["too-big", "not-found", "wrong-type", "not-allowed"];

/** Listening to a sound and adding it at the same moment share one download. */
const fetching = new Map<string, Promise<File | null>>();
const adding = new Map<string, Promise<MediaAsset | null>>();

function shared<T>({ running, key, work }: { running: Map<string, Promise<T>>; key: string; work: () => Promise<T> }): Promise<T> {
	const known = running.get(key);
	if (known) return known;
	const started = work().finally(() => running.delete(key));
	running.set(key, started);
	return started;
}

async function filesOf({ item }: { item: StockItem }): Promise<StockFile[]> {
	const { lookup, kind, files } = item;
	if (!lookup) return files;
	if (lookup.type === "commons-files") return commonsPictureFiles({ ask: askStock, lookup });
	const { status, data } = await askStock(lookup);
	if (status !== 200 || kind === "audio") throw new StockError("NASA's library didn't answer. Try again in a moment.");
	return nasaFiles({ data, kind });
}

/** The file on this computer, or null when the person stopped it. */
export function fetchStockFile({ item }: { item: StockItem }): Promise<File | null> {
	return shared({ running: fetching, key: item.id, work: () => download({ item }) });
}

async function download({ item }: { item: StockItem }): Promise<File | null> {
	const host = stockHost();
	if (!host) throw new StockError("Stock media needs the desktop app.");
	const { setProgress } = useStock.getState();
	setProgress(item.id, null);
	const stopListening = host.onProgress(({ id, received, total }) => {
		if (id === item.id) setProgress(id, total ? received / total : null);
	});
	try {
		let problem: DownloadProblem = "not-found";
		for (const { url, maxBytes } of await filesOf({ item })) {
			const result = await host.download({ id: item.id, url, kind: item.kind, maxBytes });
			if (result.ok) {
				try {
					const response = await fetch(result.url);
					if (!response.ok) throw new StockError(PROBLEMS.failed);
					return new File([await response.blob()], stockFileName({ title: item.title, mimeType: result.mimeType }), { type: result.mimeType });
				} finally {
					void host.release(result.token);
				}
			}
			problem = result.reason;
			if (!TRY_NEXT.includes(problem)) break;
		}
		if (problem === "cancelled") return null;
		throw new StockError(PROBLEMS[problem]);
	} finally {
		stopListening();
		setProgress(item.id, undefined);
	}
}

/** Puts it into the project's media. What is there already isn't fetched twice. */
export function addStockToMedia({ editor, item, file }: { editor: EditorCore; item: StockItem; file?: File | null }): Promise<MediaAsset | null> {
	const projectId = editor.project.getActive().metadata.id;
	return shared({ running: adding, key: `${projectId} ${item.id}`, work: () => addToProject({ editor, item, file, projectId }) });
}

async function addToProject({ editor, item, file, projectId }: { editor: EditorCore; item: StockItem; file?: File | null; projectId: string }): Promise<MediaAsset | null> {
	const known = editor.media.getAssets().find(({ credit, type }) => credit?.sourceUrl === item.pageUrl && type === item.kind);
	if (known) return known;
	const fetched = file ?? (await fetchStockFile({ item }));
	if (!fetched) return null;
	const [processed] = await processMediaAssets({ files: [fetched] });
	if (!processed || (processed.type !== "image" && !processed.duration)) throw new StockError(PROBLEMS["wrong-type"]);
	if (editor.project.getActiveOrNull()?.metadata.id !== projectId) return null;
	const asset = await editor.media.addMediaAsset({ projectId, asset: { ...processed, credit: creditFor({ item }) } });
	if (!asset) throw new StockError("There was no room to store it.");
	return asset;
}

/** Where an item goes: at a time on any free track, or exactly where it was dropped. */
export type StockPlace = { startTime: MediaTime } | MediaDropPlace;

export function insertStock({ editor, asset, place }: { editor: EditorCore; asset: MediaAsset; place: StockPlace }): void {
	const element = buildElementFromMedia({
		mediaId: asset.id,
		mediaType: asset.type,
		name: asset.name,
		duration: toElementDurationTicks({ seconds: asset.duration }),
		startTime: place.startTime,
	});
	if (!("trackIndex" in place)) {
		editor.timeline.insertElement({ element, placement: { mode: "auto" } });
		return;
	}
	const { trackId, trackIndex, startTime } = place;
	if (trackId === null) {
		const trackType: TrackType = asset.type === "audio" ? "audio" : "video";
		const addTrack = new AddTrackCommand({ type: trackType, index: trackIndex });
		editor.command.execute({
			command: new BatchCommand([addTrack, new InsertElementCommand({ element, placement: { mode: "explicit", trackId: addTrack.getTrackId() } })]),
		});
		return;
	}
	// The spot may have been taken while the file was on its way.
	const isFree = isTrackFree({ tracks: editor.scenes.getActiveScene().tracks, trackId, element });
	editor.timeline.insertElement({ element, placement: isFree ? { mode: "explicit", trackId } : { mode: "auto" } });
}
