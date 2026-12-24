"use client";

import { toast } from "sonner";
import type { EditorCore } from "@/core";
import { packsReady } from "@/packs";
import { downloadBlob } from "@/utils/browser";
import { TICKS_PER_SECOND, ZERO_MEDIA_TIME } from "@/wasm";
import { applyTemplate } from "../apply";
import { MOST_BYTES, readTemplateFile, TEMPLATE_EXTENSION, writeTemplateFile } from "../saved/format";
import { saveTemplate } from "../saved/save";
import { addOwnTemplate, ownTemplates, removeOwnTemplate, restoreOwnTemplate } from "../saved/store";
import { appVocabulary } from "../saved/vocabulary";
import { TemplateError, type TemplateMedia } from "../types";

function explain({ error, title }: { error: unknown; title: string }): void {
	if (!(error instanceof TemplateError)) console.error(title, error);
	toast.error(title, { description: error instanceof TemplateError ? error.message : "Try again." });
}

/** Returns whether it worked. */
export async function makeEdit({ editor, templateId, mediaIds }: { editor: EditorCore; templateId: string; mediaIds: readonly string[] }): Promise<boolean> {
	const { main, overlay, audio } = editor.scenes.getActiveScene().tracks;
	const isEmpty = [main, ...overlay, ...audio].every(({ elements }) => elements.length === 0);
	const startTime = isEmpty ? ZERO_MEDIA_TIME : editor.playback.getCurrentTime();
	try {
		const { elements } = await applyTemplate({ editor, templateId, mediaIds, startTime });
		editor.selection.setSelectedElements({ elements });
		editor.playback.seek({ time: startTime });
		toast.success("Your edit is on the timeline", { description: "Click any title to change its words. One undo takes it all back." });
		return true;
	} catch (error) {
		explain({ error, title: "Couldn't make the edit" });
		return false;
	}
}

export async function saveTimeline({ editor, name }: { editor: EditorCore; name: string }): Promise<boolean> {
	try {
		await packsReady();
		const { main, overlay, audio } = editor.scenes.getActiveScene().tracks;
		const media = new Map(editor.media.getAssets().map(({ id, name: title, type, width, height, duration }): [string, TemplateMedia] => [id, { id, type: type === "video" ? "video" : "image", name: title, width, height, seconds: duration }]));
		const { file, leftOut } = saveTemplate({
			name,
			tracks: [main, ...[...overlay].reverse(), ...audio],
			media,
			canvas: editor.project.getActive().settings.canvasSize,
			ticksPerSecond: TICKS_PER_SECOND,
			vocabulary: appVocabulary(),
		});
		addOwnTemplate({ file });
		toast.success("Template saved", { description: leftOut.length > 0 ? `Not in it: ${leftOut.join(", ")}.` : undefined });
		return true;
	} catch (error) {
		explain({ error, title: "Couldn't save the template" });
		return false;
	}
}

export async function importTemplates({ files }: { files: readonly File[] }): Promise<void> {
	if (files.length === 0) return;
	try {
		await packsReady();
		const vocabulary = appVocabulary();
		for (const file of files) {
			// Checked before reading, so a huge file is never loaded.
			if (file.size > MOST_BYTES) throw new TemplateError("This file is too big for a template.");
			addOwnTemplate({ file: readTemplateFile({ text: await file.text(), vocabulary }) });
		}
		toast.success(files.length === 1 ? "Template added" : `${files.length} templates added`);
	} catch (error) {
		explain({ error, title: "Couldn't add the template" });
	}
}

/** Characters that no system allows in a file's name. */
const FORBIDDEN = /[<>:"/\\|?*\p{Cc}]/gu;

export function exportTemplate({ id }: { id: string }): void {
	const found = ownTemplates().find((template) => template.id === id);
	if (!found) return;
	downloadBlob({
		blob: new Blob([writeTemplateFile(found.file)], { type: "application/json" }),
		filename: `${found.file.name.replace(FORBIDDEN, " ").trim() || "Template"}.${TEMPLATE_EXTENSION}`,
	});
}

export function deleteTemplate({ id }: { id: string }): void {
	const template = removeOwnTemplate({ id });
	if (template) toast(`“${template.file.name}” was deleted`, { action: { label: "Undo", onClick: () => restoreOwnTemplate({ template }) } });
}
