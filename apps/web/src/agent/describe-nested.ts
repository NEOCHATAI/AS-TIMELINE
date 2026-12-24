import { EditorCore } from "@/core";
import { nestedIn } from "@/nested/actions";
import { sceneInClip } from "@/nested/media";
import { camerasOf } from "@/nested/nest";
import type { TimelineElement } from "@/timeline";

/** What a clip made of a timeline has inside: which timeline, and its cameras. */
export function describeNested(element: TimelineElement) {
	const timelineId = sceneInClip(element);
	if (!timelineId || element.type !== "video") return {};
	const nested = nestedIn({ editor: EditorCore.getInstance(), element });
	if (!nested?.isMulticam) return { timelineId };
	const cameras = camerasOf(nested.tracks).map(({ id, elements }, index) => ({ id, number: index + 1, name: elements[0]?.name }));
	return { timelineId, cameras: cameras.map(({ number, name }) => ({ number, name })), camera: cameras.find(({ id }) => id === element.angle)?.number ?? 1 };
}
