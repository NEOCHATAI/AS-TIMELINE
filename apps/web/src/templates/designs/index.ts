import type { Design, TemplateCategory } from "../types";
import { beatCuts, gameHighlights, photoDump } from "./fast";
import { birthdayVideo, quote, topList, travelDiary } from "./stories";
import { beforeAfter, podcast, productPromo } from "./work";

export const DESIGNS: readonly Design[] = [beatCuts, travelDiary, productPromo, photoDump, topList, beforeAfter, quote, podcast, birthdayVideo, gameHighlights];

export const DESIGN_CATEGORIES: readonly TemplateCategory[] = [...new Set(DESIGNS.map(({ category }) => category))];

export const getDesign = (id: string): Design | undefined => DESIGNS.find((design) => design.id === id);
