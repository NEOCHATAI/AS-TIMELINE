import type { ReactNode } from "react";
import type {
	EffectElement,
	GraphicElement,
	ImageElement,
	MaskableElement,
	RetimableElement,
	StickerElement,
	TextElement,
	VisualElement,
	VideoElement,
	AudioElement,
	TimelineElement,
} from "@/timeline";
import type { MediaAsset, NestedTimeline } from "@/media/types";
import { AnglesTab } from "@/nested/components/angles-tab";
import { HugeiconsIcon } from "@hugeicons/react";
import {
	TextFontIcon,
	ArrowExpandIcon,
	RainDropIcon,
	MusicNote03Icon,
	MagicWand05Icon,
	DashboardSpeed02Icon,
	Motion01Icon,
	Target02Icon,
	Camera02Icon,
	UserRemove01Icon,
	Layers01Icon,
} from "@hugeicons/core-free-icons";
import { ElementParamsTab } from "./components/element-params-tab";
import { ClipEffectsTab, StandaloneEffectTab } from "@/effects/components/effects-tab";
import { MasksTab } from "@/masks/components/masks-tab";
import { SpeedTab } from "@/speed/components/speed-tab";
import { TrackTab } from "@/follow/components/track-tab";
import { CutoutTab } from "@/cutout/components/cutout-tab";
import { CombineTab } from "@/compositing/components/combine-tab";
import { MotionBlurSection } from "@/compositing/components/motion-blur-section";
import { isController } from "@/compositing/controller";
import { GraphicTab } from "@/graphics/components/graphic-tab";
import { OcShapesIcon } from "@/components/icons";
import { ClipAudioTab } from "@/audio-fx/components/clip-audio-tab";
import { MotionTab, TextAnimationTab } from "@/motion/components/motion-tab";
import {
	TEXT_FILL_PARAM_KEYS,
	TEXT_SHADOW_PARAM_KEYS,
	TEXT_STROKE_PARAM_KEYS,
} from "@/text/style-params";
import { SPACE_PARAM_KEYS } from "@/space/clip-params";
import { CameraPrompt } from "@/space/components/camera-prompt";
import { GroupedParams, type ParamGroup } from "./components/grouped-params";

const FLAT_PARAM_KEYS = [
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
];
const TRANSFORM_PARAM_KEYS = [...FLAT_PARAM_KEYS, ...SPACE_PARAM_KEYS];

const BLENDING_PARAM_KEYS = ["opacity", "blendMode"] as const;
const TEXT_PARAM_KEYS = [
	"content",
	"fontFamily",
	"fontSize",
	"color",
	"textAlign",
	"fontWeight",
	"fontStyle",
	"textDecoration",
	"letterSpacing",
	"lineHeight",
	"allCaps",
] as const;

const TEXT_GROUPS: readonly ParamGroup[] = [
	{ id: "fill", label: "Fill", keys: TEXT_FILL_PARAM_KEYS },
	{ id: "stroke", label: "Outline", keys: TEXT_STROKE_PARAM_KEYS },
	{ id: "shadow", label: "Shadow and glow", keys: TEXT_SHADOW_PARAM_KEYS },
	{
		id: "background",
		label: "Background",
		keys: [
			"background.enabled",
			"background.mode",
			"background.color",
			"background.cornerRadius",
			"background.paddingX",
			"background.paddingY",
			"background.offsetX",
			"background.offsetY",
		],
	},
	{ id: "layout", label: "Box and curve", keys: ["textBox.width", "verticalAlign", "curve"] },
];

export type TabContentProps = {
	trackId: string;
};

export type PropertiesTabDef = {
	id: string;
	label: string;
	icon: ReactNode;
	content: (props: TabContentProps) => ReactNode;
};

export type ElementPropertiesConfig = {
	defaultTab: string;
	tabs: PropertiesTabDef[];
};

function buildTransformTab({
	element,
}: {
	element: VisualElement;
}): PropertiesTabDef {
	return {
		id: "transform",
		label: "Transform",
		icon: <HugeiconsIcon icon={ArrowExpandIcon} size={16} />,
		content: ({ trackId }) => (
			<>
				<ElementParamsTab
					element={element}
					trackId={trackId}
					paramKeys={isController(element) ? FLAT_PARAM_KEYS : TRANSFORM_PARAM_KEYS}
					sectionKey="transform"
				/>
				<CameraPrompt element={element} />
			</>
		),
	};
}

function buildBlendingTab({
	element,
}: {
	element: VisualElement;
}): PropertiesTabDef {
	return {
		id: "blending",
		label: "Blending",
		icon: <HugeiconsIcon icon={RainDropIcon} size={16} />,
		content: ({ trackId }) => (
			<ElementParamsTab
				element={element}
				trackId={trackId}
				paramKeys={BLENDING_PARAM_KEYS}
				sectionKey="blending"
			/>
		),
	};
}

function buildCombineTab({ element }: { element: VisualElement }): PropertiesTabDef {
	return {
		id: "combine",
		label: "Combine",
		icon: <HugeiconsIcon icon={Layers01Icon} size={16} />,
		content: ({ trackId }) => <CombineTab element={element} trackId={trackId} />,
	};
}

function buildAudioTab({
	element,
}: {
	element: AudioElement | VideoElement;
}): PropertiesTabDef {
	return {
		id: "audio",
		label: "Audio",
		icon: <HugeiconsIcon icon={MusicNote03Icon} size={16} />,
		content: ({ trackId }) => (
			<ClipAudioTab element={element} trackId={trackId} />
		),
	};
}

function buildSpeedTab({
	element,
}: {
	element: RetimableElement;
}): PropertiesTabDef {
	return {
		id: "speed",
		label: "Speed",
		icon: <HugeiconsIcon icon={DashboardSpeed02Icon} size={16} />,
		content: ({ trackId }) => <SpeedTab element={element} trackId={trackId} />,
	};
}

function buildTrackTab({ element }: { element: VideoElement }): PropertiesTabDef {
	return {
		id: "track",
		label: "Track",
		icon: <HugeiconsIcon icon={Target02Icon} size={16} />,
		content: ({ trackId }) => <TrackTab element={element} trackId={trackId} />,
	};
}

function buildCutoutTab({ element }: { element: VideoElement | ImageElement }): PropertiesTabDef {
	return {
		id: "cutout",
		label: "Cut out",
		icon: <HugeiconsIcon icon={UserRemove01Icon} size={16} />,
		content: ({ trackId }) => <CutoutTab element={element} trackId={trackId} />,
	};
}

function buildAnglesTab({ element, nested }: { element: VideoElement; nested: NestedTimeline }): PropertiesTabDef {
	return {
		id: "angles",
		label: "Cameras",
		icon: <HugeiconsIcon icon={Camera02Icon} size={16} />,
		content: ({ trackId }) => <AnglesTab element={element} trackId={trackId} nested={nested} />,
	};
}

function buildMasksTab({
	element,
}: {
	element: MaskableElement;
}): PropertiesTabDef {
	return {
		id: "masks",
		label: "Masks",
		icon: <OcShapesIcon size={16} />,
		content: ({ trackId }) => <MasksTab element={element} trackId={trackId} />,
	};
}

function buildClipEffectsTab({
	element,
}: {
	element: VisualElement;
}): PropertiesTabDef {
	return {
		id: "effects",
		label: "Effects",
		icon: <HugeiconsIcon icon={MagicWand05Icon} size={16} />,
		content: ({ trackId }) => (
			<ClipEffectsTab element={element} trackId={trackId} />
		),
	};
}

function buildTextTab({ element }: { element: TextElement }): PropertiesTabDef {
	return {
		id: "text",
		label: "Text",
		icon: <HugeiconsIcon icon={TextFontIcon} size={16} />,
		content: ({ trackId }) => (
			<GroupedParams
				element={element}
				trackId={trackId}
				main={TEXT_PARAM_KEYS}
				groups={TEXT_GROUPS}
				sectionKey="text"
			/>
		),
	};
}

function buildMotionTab({
	element,
}: {
	element: VisualElement;
}): PropertiesTabDef {
	return {
		id: "motion",
		label: "Animate",
		icon: <HugeiconsIcon icon={Motion01Icon} size={16} />,
		content: ({ trackId }) => (
			<>
				{element.type === "text" ? (
					<TextAnimationTab element={element} trackId={trackId} />
				) : (
					<MotionTab element={element} trackId={trackId} />
				)}
				{!isController(element) && <MotionBlurSection element={element} />}
			</>
		),
	};
}

function buildGraphicTab({
	element,
}: {
	element: GraphicElement;
}): PropertiesTabDef {
	return {
		id: "graphic",
		label: "Graphic",
		icon: <OcShapesIcon size={16} />,
		content: ({ trackId }) => <GraphicTab element={element} trackId={trackId} />,
	};
}

function buildStandaloneEffectTab({
	element,
}: {
	element: EffectElement;
}): PropertiesTabDef {
	return {
		id: "effects",
		label: "Effects",
		icon: <HugeiconsIcon icon={MagicWand05Icon} size={16} />,
		content: ({ trackId }) => (
			<StandaloneEffectTab element={element} trackId={trackId} />
		),
	};
}

function getTextConfig({
	element,
}: {
	element: TextElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "text",
		tabs: [
			buildTextTab({ element }),
			buildMotionTab({ element }),
			buildTransformTab({ element }),
			buildBlendingTab({ element }),
			buildCombineTab({ element }),
			buildClipEffectsTab({ element }),
		],
	};
}

function getVideoConfig({
	element,
	mediaAsset,
}: {
	element: VideoElement;
	mediaAsset: MediaAsset | undefined;
}): ElementPropertiesConfig {
	const showAudioTab = mediaAsset?.hasAudio !== false;
	const { nested } = mediaAsset ?? {};
	return {
		defaultTab: nested?.isMulticam ? "angles" : "transform",
		tabs: [
			...(nested?.isMulticam ? [buildAnglesTab({ element, nested })] : []),
			buildTransformTab({ element }),
			...(showAudioTab ? [buildAudioTab({ element })] : []),
			buildSpeedTab({ element }),
			...(nested ? [] : [buildTrackTab({ element }), buildCutoutTab({ element })]),
			buildMotionTab({ element }),
			buildBlendingTab({ element }),
			buildCombineTab({ element }),
			buildMasksTab({ element }),
			buildClipEffectsTab({ element }),
		],
	};
}

function getImageConfig({
	element,
}: {
	element: ImageElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "transform",
		tabs: [
			buildTransformTab({ element }),
			buildCutoutTab({ element }),
			buildMotionTab({ element }),
			buildBlendingTab({ element }),
			buildCombineTab({ element }),
			buildMasksTab({ element }),
			buildClipEffectsTab({ element }),
		],
	};
}

function getStickerConfig({
	element,
}: {
	element: StickerElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "transform",
		tabs: [
			buildTransformTab({ element }),
			buildMotionTab({ element }),
			buildBlendingTab({ element }),
			buildCombineTab({ element }),
			buildClipEffectsTab({ element }),
		],
	};
}

function getGraphicConfig({
	element,
}: {
	element: GraphicElement;
}): ElementPropertiesConfig {
	if (isController(element)) {
		return { defaultTab: "transform", tabs: [buildTransformTab({ element }), buildMotionTab({ element }), buildCombineTab({ element })] };
	}
	return {
		defaultTab: "graphic",
		tabs: [
			buildGraphicTab({ element }),
			buildMotionTab({ element }),
			buildTransformTab({ element }),
			buildBlendingTab({ element }),
			buildCombineTab({ element }),
			buildMasksTab({ element }),
			buildClipEffectsTab({ element }),
		],
	};
}

function getAudioConfig({
	element,
}: {
	element: AudioElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "audio",
		tabs: [buildAudioTab({ element }), buildSpeedTab({ element })],
	};
}

function getEffectConfig({
	element,
}: {
	element: EffectElement;
}): ElementPropertiesConfig {
	return {
		defaultTab: "effects",
		tabs: [buildStandaloneEffectTab({ element })],
	};
}

export function getPropertiesConfig({
	element,
	mediaAssets,
}: {
	element: TimelineElement;
	mediaAssets: MediaAsset[];
}): ElementPropertiesConfig {
	switch (element.type) {
		case "text":
			return getTextConfig({ element });
		case "video": {
			const mediaAsset = mediaAssets.find((a) => a.id === element.mediaId);
			return getVideoConfig({ element, mediaAsset });
		}
		case "image":
			return getImageConfig({ element });
		case "sticker":
			return getStickerConfig({ element });
		case "graphic":
			return getGraphicConfig({ element });
		case "audio":
			return getAudioConfig({ element });
		case "effect":
			return getEffectConfig({ element });
	}
}
