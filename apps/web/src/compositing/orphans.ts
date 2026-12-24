// When a clip is deleted that others move with, they stay where it had taken them.

import type { EditorCore } from "@/core";
import { frameRateToFloat } from "@/fps/utils";
import { mapTracks } from "@/nested/nest";
import type { TimelineElement, TScene, VisualElement } from "@/timeline";
import { placedClips } from "./clips";
import { hasPlace } from "./matte";
import { isLinked, nearestTime, rigOf, type Stage } from "./plan-parent";
import { settle } from "./settle";
import { compositingOf, withCompositing } from "./types";

interface Around extends Omit<Stage, "tracks"> {
	/** The playhead, on the timeline that is open. */
	time: number;
	openId: string | undefined;
}

/** The clips of a timeline that lost the one they moved with. */
function orphansOf({ tracks }: TScene): VisualElement[] {
	return placedClips(tracks)
		.map(({ element }) => element)
		.filter(hasPlace)
		.filter((element) => {
			const { parent } = compositingOf(element);
			return parent !== undefined && !isLinked({ link: parent.to, tracks });
		});
}

export function hasNewOrphans({ before, after }: { before: readonly TScene[]; after: readonly TScene[] }): boolean {
	return after.some((scene) => !before.includes(scene) && orphansOf(scene).length > 0);
}

export function settleOrphans({ before, after, time, openId, ...stage }: Around & { before: readonly TScene[]; after: readonly TScene[] }): TScene[] {
	const free = ({ element, sceneId }: { element: VisualElement; sceneId: string }): TimelineElement => {
		const link = compositingOf(element).parent?.to;
		// Usually the same timeline. A clip that was put into another one left its parent behind there.
		const had = before.filter(({ tracks }) => link && isLinked({ link, tracks }));
		const scene = had.find(({ id }) => id === sceneId) ?? had[0];
		if (!scene) return element;
		const earlier = placedClips(scene.tracks).find((clip) => clip.element.id === element.id)?.element ?? element;
		const by = rigOf({ tracks: scene.tracks, ...stage }).carriedBy(element)?.(scene.id === openId ? nearestTime({ element: earlier, time }) : earlier.startTime);
		return withCompositing(by ? { ...element, ...settle({ element, by, fps: stage.fps }) } : element, { parent: undefined });
	};
	return after.map((scene) => {
		const orphans = before.includes(scene) ? [] : orphansOf(scene);
		if (orphans.length === 0) return scene;
		const settled = new Map(orphans.map((element) => [element.id, free({ element, sceneId: scene.id })]));
		return { ...scene, tracks: mapTracks(scene.tracks, (elements) => elements.map((element) => settled.get(element.id) ?? element)) };
	});
}

/** To run after every command. */
export function keepOrphansInPlace(editor: EditorCore): () => void {
	let last: readonly TScene[] = editor.scenes.getScenes();
	let isWaiting = false;
	// Undo and drags don't come by here. Waiting keeps what was there before a command that is still running.
	editor.scenes.subscribe(() => {
		if (isWaiting) return;
		isWaiting = true;
		queueMicrotask(() => {
			isWaiting = false;
			last = editor.scenes.getScenes();
		});
	});
	return () => {
		const project = editor.project.getActiveOrNull();
		const after = editor.scenes.getScenes();
		if (project && hasNewOrphans({ before: last, after })) {
			const { canvasSize, fps } = project.settings;
			const scenes = settleOrphans({
				before: last,
				after,
				canvas: canvasSize,
				mediaAssets: editor.media.getAssets(),
				fps: frameRateToFloat(fps),
				time: editor.playback.getCurrentTime(),
				openId: editor.scenes.getActiveSceneOrNull()?.id,
			});
			editor.scenes.setScenes({ scenes });
		}
		last = editor.scenes.getScenes();
	};
}
