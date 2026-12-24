import {
	getClipTimeAtSourceTime,
	getSourceSpanAtClipTime,
	getSourceTimeAtClipTime,
	getTimelineDurationForSourceSpan,
	moveRetimeStart,
} from "@/retime";
import {
	addMediaTime,
	maxMediaTime,
	type MediaTime,
	mediaTime,
	minMediaTime,
	roundFrameTicks,
	roundMediaTime,
	subMediaTime,
	TICKS_PER_SECOND,
	ZERO_MEDIA_TIME,
} from "@/wasm";
import type { FrameRate } from "opencut-wasm";
import type {
	ComputeEdgeResizeArgs,
	ComputeGroupResizeArgs,
	GroupResizeMember,
	GroupResizeResult,
	GroupResizeUpdate,
	ResizeSide,
} from "./types";

export function computeGroupResize({
	members,
	side,
	deltaTime,
	fps,
}: ComputeGroupResizeArgs): GroupResizeResult {
	return computeEdgeResize({ edges: members.map((member) => ({ member, side })), deltaTime, fps });
}

/**
 * Moves clip edges together, each on its own side. The end of one clip and the
 * start of the next make a roll; the edges around a clip that slides make a slide.
 */
export function computeEdgeResize({
	edges,
	deltaTime,
	fps,
	limits,
}: ComputeEdgeResizeArgs): GroupResizeResult {
	if (edges.length === 0 && !limits) {
		return { deltaTime: ZERO_MEDIA_TIME, updates: [] };
	}

	const minDuration = mediaTime({
		ticks: Math.round((TICKS_PER_SECOND * fps.denominator) / fps.numerator),
	});
	let minimumDeltaTime = limits?.min ?? null;
	let maximumDeltaTime = limits?.max ?? null;
	for (const { member, side } of edges) {
		const memberMinimum = getMinimumAllowedDeltaTime({ member, side, minDuration });
		const memberMaximum = getMaximumAllowedDeltaTime({ member, side, minDuration });
		minimumDeltaTime =
			minimumDeltaTime === null ? memberMinimum : maxMediaTime({ a: minimumDeltaTime, b: memberMinimum });
		if (memberMaximum !== null) {
			maximumDeltaTime =
				maximumDeltaTime === null ? memberMaximum : minMediaTime({ a: maximumDeltaTime, b: memberMaximum });
		}
	}

	// Snap the drag delta to a frame exactly once, then derive every patch
	// field from that single snapped value. This keeps the invariant
	// `trimStart + duration*rate + trimEnd == sourceDuration` exact: the same
	// delta is added on one side of the element and removed from the other,
	// so the rounding cancels by construction. Per-field rounding (the old
	// approach) couldn't preserve this because the individual rounds don't
	// compose when `sourceDuration` isn't frame-aligned.
	const finalDeltaTime = clampToFrame({ deltaTime, min: minimumDeltaTime, max: maximumDeltaTime, fps });

	return {
		deltaTime: finalDeltaTime,
		updates: edges.map(({ member, side }) => buildResizeUpdate({ member, side, deltaTime: finalDeltaTime })),
	};
}

/**
 * The nearest whole frame within the limits. Bounds that come from other clips
 * are on a frame already; at the end of the source the bound may not be, and
 * then the bound wins, because there is nothing to show past real content.
 * Staying put is always allowed, also for a clip that is a tick over its limit.
 */
export function clampToFrame({
	deltaTime,
	min,
	max,
	fps,
}: {
	deltaTime: MediaTime;
	min: MediaTime | null;
	max: MediaTime | null;
	fps: FrameRate;
}): MediaTime {
	const clamp = (time: MediaTime): MediaTime => {
		if (min !== null && time < min) return minMediaTime({ a: min, b: ZERO_MEDIA_TIME });
		if (max !== null && time > max) return maxMediaTime({ a: max, b: ZERO_MEDIA_TIME });
		return time;
	};
	const snapped = clamp(roundMediaTime({ time: roundFrameTicks({ ticks: clamp(deltaTime), fps }) }));
	return Object.is(snapped, -0) ? ZERO_MEDIA_TIME : snapped;
}

function buildResizeUpdate({
	member,
	side,
	deltaTime,
}: {
	member: GroupResizeMember;
	side: ResizeSide;
	deltaTime: MediaTime;
}): GroupResizeUpdate {
	const sourceDelta = getSourceDeltaForClipDelta({
		member,
		side,
		clipDelta: deltaTime,
	});

	if (side === "left") {
		return {
			trackId: member.trackId,
			elementId: member.elementId,
		patch: {
			trimStart: maxMediaTime({
				a: ZERO_MEDIA_TIME,
				b: addMediaTime({ a: member.trimStart, b: sourceDelta }),
			}),
			trimEnd: member.trimEnd,
			startTime: addMediaTime({ a: member.startTime, b: deltaTime }),
			duration: subMediaTime({ a: member.duration, b: deltaTime }),
			...(member.retime?.curve && { retime: moveRetimeStart({ retime: member.retime, sourceDelta }) }),
		},
		};
	}

	return {
		trackId: member.trackId,
		elementId: member.elementId,
		patch: {
			trimStart: member.trimStart,
			trimEnd: maxMediaTime({
				a: ZERO_MEDIA_TIME,
				b: subMediaTime({ a: member.trimEnd, b: sourceDelta }),
			}),
			startTime: member.startTime,
			duration: addMediaTime({ a: member.duration, b: deltaTime }),
		},
	};
}

function getMinimumAllowedDeltaTime({
	member,
	side,
	minDuration,
}: {
	member: GroupResizeMember;
	side: ResizeSide;
	minDuration: MediaTime;
}): MediaTime {
	if (side === "right") {
		return subMediaTime({ a: minDuration, b: member.duration });
	}

	const leftNeighborFloor =
		member.leftNeighborBound !== null
			? subMediaTime({ a: member.leftNeighborBound, b: member.startTime })
			: subMediaTime({ a: ZERO_MEDIA_TIME, b: member.startTime });
	if (member.sourceDuration == null) {
		return leftNeighborFloor;
	}

	if (member.retime?.curve) {
		const reach = getClipTimeAtSourceTime({ sourceTime: -member.trimStart, retime: member.retime });
		return maxMediaTime({ a: leftNeighborFloor, b: mediaTime({ ticks: Math.ceil(reach) }) });
	}

	const maximumSourceExtension = subMediaTime({
		a: getDurationForVisibleSourceSpan({
			member,
			sourceSpan: addMediaTime({
				a: getVisibleSourceSpanForDuration({
					member,
					duration: member.duration,
				}),
				b: member.trimStart,
			}),
		}),
		b: member.duration,
	});
	return maxMediaTime({
		a: leftNeighborFloor,
		b: subMediaTime({ a: ZERO_MEDIA_TIME, b: maximumSourceExtension }),
	});
}

function getMaximumAllowedDeltaTime({
	member,
	side,
	minDuration,
}: {
	member: GroupResizeMember;
	side: ResizeSide;
	minDuration: MediaTime;
}): MediaTime | null {
	if (side === "left") {
		return subMediaTime({ a: member.duration, b: minDuration });
	}

	const rightNeighborCeiling =
		member.rightNeighborBound === null
			? null
			: subMediaTime({
					a: member.rightNeighborBound,
					b: addMediaTime({ a: member.startTime, b: member.duration }),
				});
	if (member.sourceDuration == null) {
		return rightNeighborCeiling;
	}

	const maximumVisibleSourceSpan = subMediaTime({
		a: getSourceDuration({ member }),
		b: member.trimStart,
	});
	const maximumDuration = getDurationForVisibleSourceSpan({
		member,
		sourceSpan: maximumVisibleSourceSpan,
	});
	const sourceDurationCeiling = subMediaTime({
		a: maximumDuration,
		b: member.duration,
	});
	return rightNeighborCeiling === null
		? sourceDurationCeiling
		: minMediaTime({ a: rightNeighborCeiling, b: sourceDurationCeiling });
}

function getSourceDeltaForClipDelta({
	member,
	side,
	clipDelta,
}: {
	member: GroupResizeMember;
	side: ResizeSide;
	clipDelta: MediaTime;
}): MediaTime {
	const { retime } = member;
	if (!retime) {
		return clipDelta;
	}

	if (retime.curve) {
		const at = (clipTime: number) => getSourceTimeAtClipTime({ clipTime, retime });
		const edge = side === "left" ? 0 : member.duration;
		return roundMediaTime({ time: at(edge + clipDelta) - at(edge) });
	}

	const sourceDelta =
		clipDelta >= 0
			? getSourceSpanAtClipTime({
					clipTime: clipDelta,
					retime: member.retime,
				})
			: -getSourceSpanAtClipTime({
					clipTime: Math.abs(clipDelta),
					retime: member.retime,
				});
	return roundMediaTime({ time: sourceDelta });
}

function getVisibleSourceSpanForDuration({
	member,
	duration,
}: {
	member: GroupResizeMember;
	duration: MediaTime;
}): MediaTime {
	if (!member.retime) {
		return duration;
	}

	return roundMediaTime({
		time: getSourceSpanAtClipTime({
			clipTime: duration,
			retime: member.retime,
		}),
	});
}

function getDurationForVisibleSourceSpan({
	member,
	sourceSpan,
}: {
	member: GroupResizeMember;
	sourceSpan: MediaTime;
}): MediaTime {
	if (!member.retime) {
		return sourceSpan;
	}

	return roundMediaTime({
		time: getTimelineDurationForSourceSpan({
			sourceSpan,
			retime: member.retime,
		}),
	});
}

function getSourceDuration({ member }: { member: GroupResizeMember }): MediaTime {
	if (member.sourceDuration != null) {
		return member.sourceDuration;
	}

	return addMediaTime({
		a: addMediaTime({
			a: member.trimStart,
			b: getVisibleSourceSpanForDuration({
			member,
			duration: member.duration,
			}),
		}),
		b: member.trimEnd,
	});
}
