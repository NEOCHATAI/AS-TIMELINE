import type { MouseEvent as ReactMouseEvent } from "react";
import { BASE_TIMELINE_PIXELS_PER_SECOND } from "@/timeline/scale";
import { addMediaTime, type MediaTime, mediaTime, TICKS_PER_SECOND } from "@/wasm";
import {
	buildResizeMembers,
	computeEdgeResize,
	type GroupResizeMember,
	type GroupResizeResult,
	type GroupResizeUpdate,
	type ResizeEdge,
	type ResizeSide,
	snapEdges,
} from "@/timeline/group-resize";
import type { SnapPoint } from "@/timeline/snapping";
import type { SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";
import type { ElementRef } from "@/timeline/types";
import { edgeOf, findClips, isTouching, refOf, touchingAt } from "@/editing/clips";
import { companionsOf, withLinked } from "@/editing/links";
import { cutEdges, findCuts } from "@/editing/trim";
import type { FrameRate } from "opencut-wasm";

// --- Session ---

interface ResizeSession {
	kind: "active";
	startX: number;
	fps: FrameRate;
	edges: ResizeEdge[];
	/** Whether the cut between two clips is dragged, not the edge of one. */
	isRoll: boolean;
	result: GroupResizeResult | null;
}

type Session = { kind: "idle" } | ResizeSession;

// --- Config ---

export interface ResizeConfig {
	zoomLevel: number;
	snappingEnabled: boolean;
	isShiftHeld: () => boolean;
	getSceneTracks: () => SceneTracks;
	getCurrentPlayheadTime: () => MediaTime;
	getActiveProjectFps: () => FrameRate | null;
	selectedElements: ElementRef[];
	discardPreview: () => void;
	previewElements: (updates: GroupResizeUpdate[]) => void;
	commitElements: (updates: GroupResizeUpdate[], options: { isRoll: boolean }) => void;
	onSnapPointChange?: (snapPoint: SnapPoint | null) => void;
}

export interface ResizeConfigRef {
	readonly current: ResizeConfig;
}

// --- Pure helpers ---

function hasResizeChanges({
	edges,
	result,
}: {
	edges: ResizeEdge[];
	result: GroupResizeResult;
}): boolean {
	return result.updates.some((update) => {
		const member = edges.find((edge) => edge.member.elementId === update.elementId)?.member;
		return (
			member?.trimStart !== update.patch.trimStart ||
			member?.trimEnd !== update.patch.trimEnd ||
			member?.startTime !== update.patch.startTime ||
			member?.duration !== update.patch.duration
		);
	});
}

// --- Controller ---

export class ResizeController {
	private session: Session = { kind: "idle" };
	private readonly subscribers = new Set<() => void>();
	private readonly configRef: ResizeConfigRef;

	constructor(deps: { configRef: ResizeConfigRef }) {
		this.configRef = deps.configRef;
		this.onResizeStart = this.onResizeStart.bind(this);
		this.handleMouseMove = this.handleMouseMove.bind(this);
		this.handleMouseUp = this.handleMouseUp.bind(this);
	}

	private get config(): ResizeConfig {
		return this.configRef.current;
	}

	get isResizing(): boolean {
		return this.session.kind === "active";
	}

	subscribe(fn: () => void): () => void {
		this.subscribers.add(fn);
		return () => this.subscribers.delete(fn);
	}

	cancel(): void {
		this.config.discardPreview();
		this.finishSession();
	}

	destroy(): void {
		this.deactivate();
		this.subscribers.clear();
	}

	onResizeStart({
		event,
		element,
		track,
		side,
	}: {
		event: ReactMouseEvent;
		element: TimelineElement;
		track: TimelineTrack;
		side: ResizeSide;
	}): void {
		event.stopPropagation();
		event.preventDefault();

		// UI should prevent this, but be explicit: a new resize start
		// means the previous one is abandoned, not silently replaced.
		if (this.session.kind === "active") this.cancel();

		const fps = this.config.getActiveProjectFps();
		if (!fps) return;

		const ref = { trackId: track.id, elementId: element.id };
		// With Alt the cut moves. Where no other clip touches there is none, and it is a plain trim.
		const cuts = event.altKey ? this.cutsAt({ ref, side }) : [];
		const isRoll = cuts.length > 0;
		const edges = isRoll ? cuts : this.ownEdges({ ref, side });
		if (edges.length === 0) return;

		this.config.discardPreview();

		this.session = {
			kind: "active",
			startX: event.clientX,
			fps,
			edges,
			isRoll,
			result: null,
		};
		this.activate();
		this.notify();
	}

	private cutsAt({ ref, side }: { ref: ElementRef; side: ResizeSide }): ResizeEdge[] {
		const tracks = this.config.getSceneTracks();
		const clips = companionsOf({ tracks, clip: ref, selected: this.config.selectedElements });
		return cutEdges({ tracks, cuts: findCuts({ tracks, clips, side }) });
	}

	private ownEdges({ ref, side }: { ref: ElementRef; side: ResizeSide }): ResizeEdge[] {
		const { selectedElements } = this.config;
		const tracks = this.config.getSceneTracks();
		const isSelected = selectedElements.some(
			(el) => el.trackId === ref.trackId && el.elementId === ref.elementId,
		);
		const clips = findClips({ tracks, refs: isSelected ? selectedElements : withLinked({ tracks, refs: [ref] }) });
		const dragged = clips.find(({ element }) => element.id === ref.elementId);
		if (!dragged) return [];
		// Of clips in a row only the end of the row moves, or they would grow over each other.
		const ids = new Set(clips.map(({ element }) => element.id));
		const time = edgeOf({ element: dragged.element, side });
		const moving = clips.filter((clip) => {
			const next = touchingAt({ ...clip, side });
			return !next || !ids.has(next.id) || isTouching(edgeOf({ element: clip.element, side }), time);
		});
		const members: GroupResizeMember[] = buildResizeMembers({
			tracks,
			selectedElements: moving.map(refOf),
			areMakingRoom: false,
		});
		return members.map((member) => ({ member, side }));
	}

	private activate(): void {
		document.addEventListener("mousemove", this.handleMouseMove);
		document.addEventListener("mouseup", this.handleMouseUp);
	}

	private deactivate(): void {
		document.removeEventListener("mousemove", this.handleMouseMove);
		document.removeEventListener("mouseup", this.handleMouseUp);
	}

	private notify(): void {
		for (const fn of this.subscribers) fn();
	}

	private finishSession(): void {
		this.session = { kind: "idle" };
		this.deactivate();
		this.config.onSnapPointChange?.(null);
		this.notify();
	}

	private snappedDelta({
		session,
		rawDeltaTime,
	}: {
		session: ResizeSession;
		rawDeltaTime: MediaTime;
	}): MediaTime {
		const { snappingEnabled, isShiftHeld, zoomLevel } = this.config;

		if (!snappingEnabled || isShiftHeld()) {
			this.config.onSnapPointChange?.(null);
			return rawDeltaTime;
		}

		const { deltaTime, snapPoint } = snapEdges({
			edgeTimes: session.edges.map(({ member, side }) =>
				side === "left" ? member.startTime : addMediaTime({ a: member.startTime, b: member.duration }),
			),
			deltaTime: rawDeltaTime,
			tracks: this.config.getSceneTracks(),
			excludeElementIds: new Set(session.edges.map(({ member }) => member.elementId)),
			playheadTime: this.config.getCurrentPlayheadTime(),
			zoomLevel,
		});
		this.config.onSnapPointChange?.(snapPoint);
		return deltaTime;
	}

	private handleMouseMove({ clientX }: MouseEvent): void {
		if (this.session.kind !== "active") return;
		const session = this.session;

		const rawDeltaTime = mediaTime({
			ticks: Math.round(
				((clientX - session.startX) /
					(BASE_TIMELINE_PIXELS_PER_SECOND * this.config.zoomLevel)) *
					TICKS_PER_SECOND,
			),
		});
		const deltaTime = this.snappedDelta({ session, rawDeltaTime });
		const result = computeEdgeResize({
			edges: session.edges,
			deltaTime,
			fps: session.fps,
		});

		session.result = result;
		this.config.previewElements(result.updates);
	}

	private handleMouseUp(): void {
		if (this.session.kind !== "active") return;
		const session = this.session;

		this.config.discardPreview();

		if (
			session.result &&
			hasResizeChanges({ edges: session.edges, result: session.result })
		) {
			this.config.commitElements(session.result.updates, { isRoll: session.isRoll });
		}

		this.finishSession();
	}
}
