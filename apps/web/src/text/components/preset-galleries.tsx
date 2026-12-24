"use client";

import { useMemo, useState } from "react";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { Segmented } from "@/components/ui/segmented";
import { useEditor } from "@/editor/use-editor";
import { setClipMotion } from "@/motion/clip-params";
import { EDGE_MOTIONS, LOOP_MOTIONS } from "@/motion/presets";
import type { MotionPhase } from "@/motion/types";
import type { ParamValues } from "@/params";
import { DEFAULTS } from "@/timeline/defaults";
import { PresetTile } from "@/titles/components/preset-tile";
import { GALLERY_GRID } from "@/titles/components/title-gallery";
import { TEXT_EDGE_PRESETS, TEXT_LOOP_PRESETS } from "../animation/presets";
import { addText, setTextAnimation, setTextLook, textAnimationSettings } from "../apply";
import { TEXT_LOOKS, type TextLook } from "../looks";
import { animationPainter, lookPainter, motionPainter } from "../preview-clips";

const PHASES = [
	{ value: "in", label: "In" },
	{ value: "out", label: "Out" },
	{ value: "loop", label: "Loop" },
] as const;

const NOTE = "text-muted-foreground text-[0.7rem] leading-relaxed";

function useSelectedClips() {
	const editor = useEditor();
	const targets = useEditor((e) => e.selection.getSelectedElements());
	useEditor((e) => e.scenes.getActiveScene().tracks);
	const elements = editor.timeline.getElementsWithTracks({ elements: targets }).map(({ element }) => element);
	return {
		editor,
		targets,
		texts: elements.filter(({ type }) => type === "text"),
		visuals: elements.filter(({ type }) => type !== "audio" && type !== "effect"),
	};
}

/** The value all clips share, for marking the preset in use. */
function shared({ clips, key }: { clips: ReadonlyArray<{ params: ParamValues }>; key: string }) {
	const values = new Set(clips.map(({ params }) => params[key]));
	return values.size === 1 ? [...values][0] : undefined;
}

export function LookGallery() {
	const { editor, targets, texts } = useSelectedClips();
	const current = shared({ clips: texts, key: "text.look" });
	const use = (look: TextLook) => {
		if (texts.length > 0) setTextLook({ editor, targets, lookId: look.id });
		else addText({ editor, lookId: look.id });
	};
	return (
		<div className="flex flex-col gap-3">
			<p className={NOTE}>{texts.length > 0 ? "Click a style to use it on the selected text." : "Click a style to add a text with it, or drag plain text to the timeline."}</p>
			<div className={GALLERY_GRID}>
				<DraggableItem
					name="Default text"
					containerClassName="w-full"
					preview={
						<div className="flex size-full items-center justify-center bg-[linear-gradient(160deg,#46536a,#232b3b)]">
							<span className="text-sm text-white select-none">Default text</span>
						</div>
					}
					dragData={{
						id: "temp-text-id",
						type: DEFAULTS.text.element.type,
						name: DEFAULTS.text.element.name,
						content: "Default text",
					}}
					aspectRatio={16 / 10}
					onAddToTimeline={() => addText({ editor })}
				/>
				{TEXT_LOOKS.map((look) => (
					<LookTile key={look.id} look={look} isActive={current === look.id} onSelect={() => use(look)} />
				))}
			</div>
		</div>
	);
}

function LookTile({ look, isActive, onSelect }: { look: TextLook; isActive: boolean; onSelect: () => void }) {
	const prepare = useMemo(() => () => lookPainter({ look, sample: look.name }), [look]);
	return <PresetTile name={look.name} testId={`look-${look.id}`} prepare={prepare} seconds={10} poster={1} isActive={isActive} onSelect={onSelect} />;
}

const CLIP_SECONDS = 2.6;
const LOOP_SECONDS = 6;

export function AnimationGallery() {
	const [phase, setPhase] = useState<MotionPhase>("in");
	const { editor, targets, texts, visuals } = useSelectedClips();
	const textKey = phase === "loop" ? "animateLoop" : phase === "in" ? "animateIn" : "animateOut";
	const currentText = shared({ clips: texts, key: textKey }) ?? "none";
	const currentMotion = shared({ clips: visuals, key: `motion.${phase}` }) ?? "none";
	const isTextOnly = visuals.length === texts.length;

	const useText = (preset: string) => {
		const next = preset === currentText && texts.length > 0 ? "none" : preset;
		if (texts.length > 0) setTextAnimation({ editor, targets, phase, preset: next });
		else addText({ editor, params: { fontFamily: "Inter", fontWeight: "bold", ...textAnimationSettings({ phase, preset }) } });
	};

	return (
		<div className="flex flex-col gap-3">
			<Segmented label="When" value={phase} onChange={setPhase} items={PHASES} />
			{isTextOnly && (
				<section className="flex flex-col gap-2">
					<h3 className="text-muted-foreground text-xs">Letters, words and lines</h3>
					<p className={NOTE}>{texts.length > 0 ? "Click to use it on the selected text, again to remove it." : "Click to add a text that moves this way."}</p>
					<div className={GALLERY_GRID}>
						{(phase === "loop" ? TEXT_LOOP_PRESETS : TEXT_EDGE_PRESETS).map(({ id, name }) => (
							<AnimationTile key={`${phase}-${id}`} phase={phase} id={id} name={name} isActive={texts.length > 0 && currentText === id} onSelect={() => useText(id)} />
						))}
					</div>
				</section>
			)}
			<section className="flex flex-col gap-2">
				<h3 className="text-muted-foreground text-xs">Whole clip</h3>
				<p className={NOTE}>{visuals.length > 0 ? "Click to use it on the selected clips, again to remove it." : "Select a video, picture, shape or text on the timeline first."}</p>
				<div className={GALLERY_GRID}>
					{(phase === "loop" ? LOOP_MOTIONS : EDGE_MOTIONS).map(({ id, name }) => (
						<MotionTile
							key={`${phase}-${id}`}
							phase={phase}
							id={id}
							name={name}
							isDisabled={visuals.length === 0}
							isActive={visuals.length > 0 && currentMotion === id}
							onSelect={() => setClipMotion({ editor, targets, phase, preset: currentMotion === id ? "none" : id })}
						/>
					))}
				</div>
			</section>
		</div>
	);
}

interface AnimationTileProps {
	phase: MotionPhase;
	id: string;
	name: string;
	isActive: boolean;
	isDisabled?: boolean;
	onSelect: () => void;
}

const lengthOf = (phase: MotionPhase) => (phase === "loop" ? LOOP_SECONDS : CLIP_SECONDS);

function AnimationTile({ phase, id, name, ...tile }: AnimationTileProps) {
	const seconds = lengthOf(phase);
	const prepare = useMemo(() => () => animationPainter({ sample: name, seconds, look: textAnimationSettings({ phase, preset: id }) }), [name, seconds, phase, id]);
	return <PresetTile name={name} testId={`animate-${phase}-${id}`} prepare={prepare} seconds={seconds} poster={seconds / 2} {...tile} />;
}

function MotionTile({ phase, id, name, ...tile }: AnimationTileProps) {
	const seconds = lengthOf(phase);
	const prepare = useMemo(() => () => motionPainter({ seconds, look: { [`motion.${phase}`]: id } }), [seconds, phase, id]);
	return <PresetTile name={name} testId={`motion-${phase}-${id}`} prepare={prepare} seconds={seconds} poster={phase === "loop" ? 0 : seconds / 2} {...tile} />;
}
