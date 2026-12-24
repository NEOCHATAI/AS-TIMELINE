"use client";

import { SectionField } from "@/components/section";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { act, Hint, ToggleRow } from "@/compositing/components/shared";
import { useEditor } from "@/editor/use-editor";
import { effectsRegistry } from "@/effects/registry";
import { useFollowStore } from "@/follow/follow-store";
import type { MaskableElement } from "@/timeline";
import { changeMask, type MaskChange, tieMaskToTarget, untieMask } from "../actions";
import type { Mask } from "../types";

const ALL = "all";
const SEVERAL = "several";

/** What a mask does, and how it goes with the ones before it. */
export function MaskPurpose({ element, mask, joins }: { element: MaskableElement; mask: Mask; joins: boolean }) {
	const editor = useEditor();
	const change = (next: MaskChange) => act(() => changeMask({ editor, clipId: element.id, maskId: mask.id, change: next }));
	const { limits, mode = "add" } = mask;
	const effects = element.effects ?? [];
	const picked = Array.isArray(limits) ? (limits.length === 1 ? limits[0] : SEVERAL) : ALL;

	return (
		<>
			<SectionField label="Use it to">
				<Segmented
					label="What the mask does"
					value={limits ? "effects" : "cut"}
					onChange={(use) => change({ limits: use === "effects" ? ALL : null })}
					items={[
						{ value: "cut", label: "Cut the clip", title: "Shows only the part inside" },
						{ value: "effects", label: "Limit effects", title: "Keeps the whole clip, with its effects only inside" },
					]}
				/>
			</SectionField>
			{limits && (
				<>
					{effects.length === 0 ? (
						<Hint>Add an effect or a color change under Effects. It will stay inside this shape.</Hint>
					) : (
						<SectionField label="Which effects">
							<Select value={picked} onValueChange={(id) => change({ limits: id === ALL ? ALL : [id] })}>
								<SelectTrigger className="w-full" aria-label="Which effects stay inside">
									<SelectValue placeholder="Choose an effect" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value={ALL}>All effects</SelectItem>
									{picked === SEVERAL && (
										<SelectItem value={SEVERAL} disabled>
											Several effects
										</SelectItem>
									)}
									{effects.map(({ id, type }) => (
										<SelectItem key={id} value={id}>
											{effectsRegistry.has(type) ? effectsRegistry.get(type).name : type}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</SectionField>
					)}
					<SectionField label="Where they show">
						<Segmented
							label="Where the effects show"
							value={mask.params.inverted ? "outside" : "inside"}
							onChange={(side) => change({ params: { inverted: side === "outside" } })}
							items={[
								{ value: "inside", label: "Inside" },
								{ value: "outside", label: "Outside" },
							]}
						/>
					</SectionField>
				</>
			)}
			{joins && (
				<SectionField label="With the masks above it">
					<Segmented
						label="How it goes with the masks above it"
						value={mode}
						onChange={(next) => change({ mode: next })}
						items={[
							{ value: "add", label: "Add", title: "Shows what is inside either of them" },
							{ value: "subtract", label: "Cut away", title: "Takes this shape out of them" },
							{ value: "intersect", label: "Overlap", title: "Keeps only what is inside all of them" },
						]}
					/>
				</SectionField>
			)}
		</>
	);
}

/** Makes a mask move with what was followed under Track. */
export function MaskFollowing({ element, mask }: { element: MaskableElement; mask: Mask }) {
	const editor = useEditor();
	const target = useFollowStore(({ targets }) => targets[element.id]);
	if (element.type !== "video") return null;
	const { path } = mask;
	const clip = { editor, clipId: element.id, maskId: mask.id };
	if (!path && target?.mediaId !== element.mediaId) {
		return <Hint>To make it move with a face or a thing, pick what to follow under Track first.</Hint>;
	}
	return (
		<>
			<ToggleRow label="Move with what was followed" isOn={path !== undefined} onChange={(isOn) => act(() => (isOn ? tieMaskToTarget(clip) : untieMask(clip)))} />
			{path && (
				<>
					<ToggleRow label="Grow and shrink with it" isOn={path.withSize} onChange={(withSize) => act(() => changeMask({ ...clip, change: { withSize } }))} />
					<ToggleRow label="Turn with it" isOn={path.withTurn} onChange={(withTurn) => act(() => changeMask({ ...clip, change: { withTurn } }))} />
					{path.mediaId !== element.mediaId && <Hint>This clip shows another video now, so the mask stays still.</Hint>}
				</>
			)}
		</>
	);
}
