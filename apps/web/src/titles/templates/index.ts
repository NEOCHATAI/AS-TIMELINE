import type { TitleCategory, TitleTemplate } from "../spec";
import { gaming, news } from "./broadcast";
import { lowerThirds } from "./lower-thirds";
import { openers } from "./openers";
import { minimal, quotes, social } from "./social";
import { chapters, countdowns, credits, endCards } from "./stories";

export const TITLE_TEMPLATES: readonly TitleTemplate[] = [
	...openers,
	...lowerThirds,
	...social,
	...quotes,
	...chapters,
	...gaming,
	...news,
	...minimal,
	...countdowns,
	...endCards,
	...credits,
];

export const TITLE_CATEGORIES: readonly TitleCategory[] = [...new Set(TITLE_TEMPLATES.map(({ category }) => category))];

export const getTitleTemplate = (id: string): TitleTemplate | undefined => TITLE_TEMPLATES.find((template) => template.id === id);
