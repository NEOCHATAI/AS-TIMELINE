import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { generateUUID } from "@/utils/id";
import { TemplateError } from "../types";
import type { TemplateFile } from "./format";

export interface OwnTemplate {
	id: string;
	file: TemplateFile;
}

interface OwnTemplatesState {
	templates: OwnTemplate[];
}

/** Templates the person saved or imported. Kept on this computer, for every project. */
export const useOwnTemplates = create<OwnTemplatesState>()(
	persist((): OwnTemplatesState => ({ templates: [] }), { name: "as-timeline-templates", version: 1, storage: createJSONStorage(() => localStorage) }),
);

export const ownTemplates = () => useOwnTemplates.getState().templates;

/** Returns its id. Throws when there is no room left to keep it. */
export function addOwnTemplate({ file }: { file: TemplateFile }): string {
	const before = useOwnTemplates.getState();
	const id = `own-${generateUUID()}`;
	try {
		useOwnTemplates.setState({ templates: [{ id, file }, ...before.templates] });
	} catch {
		useOwnTemplates.setState(before);
		throw new TemplateError("There is no room for another template. Remove one you don't need.");
	}
	return id;
}

export function removeOwnTemplate({ id }: { id: string }): OwnTemplate | null {
	const found = ownTemplates().find((template) => template.id === id);
	if (found) useOwnTemplates.setState({ templates: ownTemplates().filter((template) => template !== found) });
	return found ?? null;
}

export function restoreOwnTemplate({ template }: { template: OwnTemplate }): void {
	useOwnTemplates.setState({ templates: [template, ...ownTemplates()] });
}
