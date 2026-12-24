import { isRetimableElement, type SceneTracks } from "@/timeline";
import type { ElementRef } from "@/timeline/types";
import { addMediaTime, maxMediaTime, type MediaTime, minMediaTime } from "@/wasm";
import type { GroupResizeMember } from "./types";

export function buildResizeMembers({
	tracks,
	selectedElements,
	areMakingRoom = true,
}: {
	tracks: SceneTracks;
	selectedElements: ElementRef[];
	/** False when these clips can stand in each other's way, as when they are all trimmed on the same side. */
	areMakingRoom?: boolean;
}): GroupResizeMember[] {
	const selectedElementIds = new Set(
		areMakingRoom ? selectedElements.map((el) => el.elementId) : [],
	);
	const trackMap = new Map(
		[...tracks.overlay, tracks.main, ...tracks.audio].map((track) => [
			track.id,
			track,
		]),
	);

	return selectedElements.flatMap(({ trackId, elementId }) => {
		const track = trackMap.get(trackId);
		const element = track?.elements.find((el) => el.id === elementId);
		if (!track || !element) return [];

		const otherElements = track.elements.filter(
			(el) => el.id !== elementId && !selectedElementIds.has(el.id),
		);
		const leftNeighborBound = otherElements
			.filter(
				(el) =>
					addMediaTime({ a: el.startTime, b: el.duration }) <=
					element.startTime,
			)
			.reduce<MediaTime | null>((bound, el) => {
				const elementEnd = addMediaTime({
					a: el.startTime,
					b: el.duration,
				});
				return bound === null
					? elementEnd
					: maxMediaTime({ a: bound, b: elementEnd });
			}, null);
		const rightNeighborBound = otherElements
			.filter(
				(el) =>
					el.startTime >= addMediaTime({ a: element.startTime, b: element.duration }),
			)
			.reduce<MediaTime | null>(
				(bound, el) =>
					bound === null
						? el.startTime
						: minMediaTime({ a: bound, b: el.startTime }),
				null,
			);

		return [
			{
				trackId,
				elementId,
				startTime: element.startTime,
				duration: element.duration,
				trimStart: element.trimStart,
				trimEnd: element.trimEnd,
				sourceDuration: element.sourceDuration,
				retime: isRetimableElement(element) ? element.retime : undefined,
				leftNeighborBound,
				rightNeighborBound,
			},
		];
	});
}
