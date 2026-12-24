// Agent tools for timelines inside timelines, multicam, ready-made edits and
// the free stock library.

import { breakCompound, chooseCamera, goBack, insertTimeline, makeCompound, makeMulticam, nestedIn, openClip } from "@/nested/actions";
import { camerasOf, usersOf } from "@/nested/nest";
import { addStockToMedia, insertStock } from "@/stock/add";
import { creditsText, usedCredits } from "@/stock/credits";
import { askStock, stockHost } from "@/stock/host";
import { SERVICES, searchService, withoutRepeats } from "@/stock/search";
import { StockError, type StockItem, type StockKind } from "@/stock/types";
import { applyTemplate, listTemplates } from "@/templates";
import { calculateTotalDuration } from "@/timeline";
import { core, describeAsset, describeClipById, describeTimeline, findClip, type Handler, handler, requireProject, toSeconds, toTime } from "./project-access";

const ref = (elementId: string) => ({ trackId: findClip(elementId).track.id, elementId });

/** Every timeline of the project, and which one the other tools work on. */
export function describeTimelines() {
	const { scenes } = core();
	const all = scenes.getScenes();
	const open = scenes.getActiveScene().id;
	return all.map(({ id, name, kind, isMain, tracks }) => ({
		id,
		name,
		kind: kind ?? (isMain ? "main" : "timeline"),
		isOpen: id === open,
		duration: toSeconds(calculateTotalDuration({ tracks })),
		usedIn: usersOf({ scenes: all, sceneId: id }).map((scene) => scene.id),
	}));
}

/** What the last searches found, so an item can be added by its id. */
const found = new Map<string, StockItem>();

export const libraryHandlers: Record<string, Handler> = {
	make_compound: handler<{ elementIds: string[]; name?: string }>(({ elementIds, name }) => {
		requireProject();
		return describeClipById(makeCompound({ editor: core(), clips: elementIds.map(ref), name }).elementId);
	}),

	break_compound: handler<{ elementId: string }>(({ elementId }) => {
		requireProject();
		const { clips, hadLook } = breakCompound({ editor: core(), clip: ref(elementId) });
		return { clips: clips.map((clip) => describeClipById(clip.elementId)), note: hadLook ? "Effects and masks set on the compound clip itself are gone." : undefined };
	}),

	open_timeline: handler<{ elementId?: string; timelineId?: string; back?: boolean }>(({ elementId, timelineId, back }) => {
		requireProject();
		const editor = core();
		if ([elementId, timelineId, back || undefined].filter((value) => value !== undefined).length !== 1) throw new Error("Pass one of elementId, timelineId or back.");
		if (elementId && !openClip({ editor, clip: ref(elementId) })) throw new Error("This clip has no timeline inside.");
		if (back && !goBack({ editor })) throw new Error("No other timeline has this one as a clip.");
		if (timelineId) {
			if (!editor.scenes.getScenes().some(({ id }) => id === timelineId)) throw new Error(`There is no timeline ${timelineId}. See timelines in get_timeline.`);
			editor.playback.pause();
			editor.scenes.show({ sceneId: timelineId });
		}
		return { timelines: describeTimelines(), ...describeTimeline() };
	}),

	add_timeline_clip: handler<{ timelineId: string; start?: number }>(({ timelineId, start }) => {
		requireProject();
		const editor = core();
		if (start !== undefined) editor.playback.seek({ time: toTime(start) });
		return describeClipById(insertTimeline({ editor, sceneId: timelineId }).elementId);
	}),

	make_multicam: handler<{ elementIds: string[]; name?: string }>(async ({ elementIds, name }) => {
		requireProject();
		const { clip, unmatched } = await makeMulticam({ editor: core(), clips: elementIds.map(ref), name });
		return { clip: describeClipById(clip.elementId), unmatched, note: unmatched.length > 0 ? "The sound of these didn't match the first clip, so they kept their old distance to it. Check them with watch_video." : undefined };
	}),

	switch_camera: handler<{ elementId: string; camera: number; time?: number }>(({ elementId, camera, time }) => {
		requireProject();
		const editor = core();
		const { track, element } = findClip(elementId);
		const nested = nestedIn({ editor, element });
		if (!nested?.isMulticam) throw new Error("This isn't a multicam clip. Make one with make_multicam.");
		const cameras = camerasOf(nested.tracks);
		const chosen = cameras[camera - 1];
		if (!chosen) throw new Error(`This clip has cameras 1 to ${cameras.length}.`);
		const at = time === undefined ? element.startTime : toTime(time);
		if (at < element.startTime || at >= element.startTime + element.duration) {
			throw new Error(`Time ${time}s is outside the clip (${toSeconds(element.startTime)}s to ${toSeconds(element.startTime + element.duration)}s).`);
		}
		editor.playback.seek({ time: at });
		const now = chooseCamera({ editor, clip: { trackId: track.id, elementId }, camera: chosen.id, isCut: time !== undefined });
		if (!now) throw new Error("That camera can't be shown here.");
		return describeClipById(now.elementId);
	}),

	apply_template: handler<{ template: string; mediaIds: string[]; start?: number }>(async ({ template, mediaIds, start }) => {
		requireProject();
		if (!listTemplates().some(({ id }) => id === template)) throw new Error(`There is no template "${template}". See list_styles, kind templates.`);
		const { elements, seconds } = await applyTemplate({ editor: core(), templateId: template, mediaIds, startTime: toTime(start ?? 0) });
		return { seconds: Number(seconds.toFixed(2)), clips: elements.map(({ elementId }) => describeClipById(elementId)) };
	}),

	search_stock: handler<{ kind: StockKind; query: string; page?: number; shareAlike?: boolean }>(async ({ kind, query, page = 1, shareAlike = false }) => {
		if (!stockHost()) throw new Error("Stock media needs the desktop app.");
		const problems: string[] = [];
		const pages = await Promise.all(
			SERVICES[kind].map((service) =>
				searchService({ ask: askStock, service, page, search: { kind, query, withShareAlike: shareAlike } }).catch((error: unknown) => {
					problems.push(error instanceof StockError ? error.message : `${service} didn't answer.`);
					return { items: [], hasMore: false };
				}),
			),
		);
		const items = withoutRepeats({ items: pages.flatMap((result) => result.items) });
		for (const item of items) found.set(item.id, item);
		return {
			items: items.map(({ id, title, author, licence, site, pageUrl, width, height, seconds }) => ({ id, title, author, licence: licence.name, site, pageUrl, width, height, seconds })),
			hasMore: pages.some(({ hasMore }) => hasMore),
			problems: problems.length > 0 ? problems : undefined,
		};
	}),

	add_stock: handler<{ itemId: string; start?: number }>(async ({ itemId, start }) => {
		requireProject();
		const editor = core();
		const item = found.get(itemId);
		if (!item) throw new Error("Search for it first with search_stock, then pass the id of a result.");
		const asset = await addStockToMedia({ editor, item });
		if (!asset) throw new Error("The download was stopped.");
		if (start !== undefined) insertStock({ editor, asset, place: { startTime: toTime(start) } });
		const credits = usedCredits({ scenes: editor.scenes.getScenes(), assets: editor.media.getAssets() });
		return { media: describeAsset(asset), credits: creditsText({ credits }) || undefined };
	}),
};
