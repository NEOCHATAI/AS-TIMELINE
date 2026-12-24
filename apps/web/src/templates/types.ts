// The language ready-made edits are written in. Everything is in seconds and in
// shares of the canvas, so one design fits any length and any shape of video.

import type { ParamValues } from "@/params";
import type { TitleTemplate } from "@/titles/spec";
import type { CanvasSize } from "@/titles/types";

export type { CanvasSize };

export type CanvasShape = "wide" | "tall" | "square";

export interface TemplateMedia {
	id: string;
	type: "video" | "image";
	name: string;
	width?: number;
	height?: number;
	/** Length of a video. */
	seconds?: number;
}

/** A part of the canvas: where its middle is and how big it is, as shares of the canvas. */
export interface Cell {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface EffectStep {
	type: string;
	params: ParamValues;
}

export type MaskKind = "rectangle" | "ellipse" | "heart" | "diamond" | "star";

export interface FrameMask {
	type: MaskKind;
	/** The outline of the mask, relative to the cell. */
	params: ParamValues;
}

/** One picture in a shot. */
export interface Frame {
	/** Which of the person's clips, counted from 0. Numbers past the last one start over. */
	clip: number;
	/** The whole canvas unless given. */
	cell?: Cell;
	/** "cover" fills the cell and cuts off the rest; "inside" shows the whole picture. */
	fit?: "cover" | "inside";
	rotate?: number;
	/** An edge like on a printed photo, in hundredths of the canvas's short side. */
	border?: { size: number; color: string };
	mask?: FrameMask;
	/** Seconds after the shot starts. */
	delay?: number;
	/** Seconds on screen, instead of until the shot ends. */
	hold?: number;
	/** Motion, opacity and other clip settings. */
	look?: ParamValues;
	effects?: EffectStep[];
	transitionIn?: PlanTransition;
	transitionOut?: PlanTransition;
	/** A copy behind the real picture: never heard. */
	isBackdrop?: boolean;
}

export interface PlanTransition {
	type: string;
	seconds: number;
	params?: ParamValues;
}

export interface ShotTitle {
	/** One of the app's titles by id, or a design of its own. */
	title: string | TitleTemplate;
	texts?: Readonly<Record<string, string>>;
	/** Seconds after the shot starts. */
	delay?: number;
	/** May go on over the next shots. Until the end of the shot when left out. */
	seconds?: number;
}

/** What is on screen between two cuts. The first frame is at the back and on the main track. */
export interface Shot {
	seconds: number;
	frames: Frame[];
	titles?: ShotTitle[];
	/** How it follows the shot before. */
	transition?: PlanTransition;
}

export type TemplateCategory = "Fast" | "Stories" | "Business" | "Social" | "Talk" | "Celebrate" | "Gaming";

export interface Design {
	id: string;
	name: string;
	category: TemplateCategory;
	/** One plain sentence: what it makes. */
	about: string;
	keywords: string[];
	/** How many clips it looks best with. */
	slots: number;
	/** With fewer clips than this, they come back. */
	fewest: number;
	/** Whether the clips are heard. Fast cuts of speech only sound broken. */
	keepsSound: boolean;
	/** Colour for every clip. */
	look?: EffectStep[];
	/** Laid over the whole edit. */
	over?: EffectStep[];
	shots(args: { count: number; shape: CanvasShape }): Shot[];
}

/** A clip of the finished edit, still in seconds. */
export interface PlanClip {
	media: TemplateMedia;
	/** 0 is the main track, higher ones are above it. */
	lane: number;
	start: number;
	seconds: number;
	/** Where in the video it starts. */
	from: number;
	/** Ready clip settings, with place and size for this canvas. */
	params: ParamValues;
	mask?: FrameMask;
	effects: EffectStep[];
	transitionIn?: PlanTransition;
	transitionOut?: PlanTransition;
	isMuted: boolean;
}

export interface PlanTitle {
	template: string | TitleTemplate;
	texts: Readonly<Record<string, string>>;
	start: number;
	seconds: number;
}

/** A text or shape with its settings for this canvas. */
export interface PlanGraphic {
	type: "text" | "graphic";
	definitionId?: string;
	name: string;
	start: number;
	seconds: number;
	params: ParamValues;
	/** Order from back to front. */
	lane: number;
	effects: EffectStep[];
	transitionIn?: PlanTransition;
	transitionOut?: PlanTransition;
}

export interface PlanOver extends EffectStep {
	start: number;
	seconds: number;
}

export interface Plan {
	seconds: number;
	clips: PlanClip[];
	titles: PlanTitle[];
	graphics: PlanGraphic[];
	over: PlanOver[];
}

/** Something to tell the person, in their words. */
export class TemplateError extends Error {}
