"use client";

import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useEditor } from "@/editor/use-editor";
import { setExpression, tryExpression } from "@/expressions/apply";
import type { NumberParamDefinition } from "@/params";
import { cn } from "@/utils/ui";
import type { FormulaSetting } from "../hooks/use-keyframed-param-property";
import { ExpressionForm } from "./expression-form";

/** React passes events from the popover on to the row, where a drag changes the value and a double-click resets it. */
const keepInside = (event: SyntheticEvent) => event.stopPropagation();

/** The small "fx" on a number's row: a formula that works the number out on every frame. */
export function ExpressionButton({
	param,
	setting,
}: {
	param: NumberParamDefinition;
	setting: FormulaSetting;
}) {
	const editor = useEditor();
	const [isOpen, setIsOpen] = useState(false);
	const [draft, setDraft] = useState("");
	const isPreviewingRef = useRef(false);
	const { trackId, elementId, propertyPath, localTime, expression } = setting;
	const target = { editor, trackId, elementId, propertyPath, localTime };
	const isSet = expression !== "";
	const label = param.label.toLowerCase();

	const stopPreview = () => {
		if (!isPreviewingRef.current) return;
		isPreviewingRef.current = false;
		editor.timeline.discardPreview();
	};
	// The row can go away with the popover open, for example when the clip is deleted.
	useEffect(
		() => () => {
			if (isPreviewingRef.current) editor.timeline.discardPreview();
		},
		[editor],
	);

	const change = (text: string) => {
		setDraft(text);
		const trial = tryExpression({ ...target, expression: text });
		// A half-typed formula leaves the last working one on screen.
		if (trial.problem !== null) return;
		isPreviewingRef.current = true;
		editor.timeline.previewElements({
			// Not undefined: a preview takes that for no change.
			updates: [{ trackId, elementId, updates: { animations: trial.animations ?? {} } }],
		});
	};

	const cancel = () => {
		stopPreview();
		setIsOpen(false);
	};

	const apply = (text: string) => {
		stopPreview();
		setIsOpen(false);
		try {
			setExpression({ editor, trackId, elementId, propertyPath, expression: text });
		} catch (error) {
			toast.error("The formula wasn't saved", {
				description: error instanceof Error ? error.message : undefined,
			});
		}
	};

	const changeOpen = (nextOpen: boolean) => {
		if (!nextOpen) {
			apply(draft);
			return;
		}
		setDraft(expression);
		setIsOpen(true);
	};

	return (
		<Popover open={isOpen} onOpenChange={changeOpen}>
			<PopoverTrigger asChild>
				<Button
					variant="text"
					aria-label={isSet ? `Edit the ${label} formula` : `Add a ${label} formula`}
					title={isSet ? `Formula: ${expression}` : `Add a ${label} formula`}
					className={cn(
						"mb-0.5 text-[0.65rem] leading-none font-semibold italic",
						isSet ? "text-primary" : "text-muted-foreground",
					)}
					onDoubleClick={keepInside}
				>
					fx
				</Button>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				className="w-72 p-3"
				onPointerDown={keepInside}
				onDoubleClick={keepInside}
				onDragStart={keepInside}
				onEscapeKeyDown={(event) => {
					event.preventDefault();
					cancel();
				}}
			>
				<ExpressionForm
					param={param}
					target={target}
					draft={draft}
					isSet={isSet}
					keyframeCount={setting.keyframeCount}
					onChange={change}
					onApply={() => apply(draft)}
					onRemove={() => apply("")}
				/>
			</PopoverContent>
		</Popover>
	);
}
