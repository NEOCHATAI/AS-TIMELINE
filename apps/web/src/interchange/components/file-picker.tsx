"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

export function FilePicker({
	label,
	accept,
	isFolder = false,
	variant = "outline",
	onFiles,
}: {
	label: string;
	accept?: string;
	isFolder?: boolean;
	variant?: "default" | "outline";
	onFiles: (files: File[]) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		// React has no prop for it.
		input.current?.toggleAttribute("webkitdirectory", isFolder);
	}, [isFolder]);
	return (
		<>
			<input
				ref={input}
				type="file"
				multiple
				accept={accept}
				className="hidden"
				aria-label={label}
				onChange={(event) => {
					onFiles([...(event.target.files ?? [])]);
					event.target.value = "";
				}}
			/>
			<Button variant={variant} size={variant === "outline" ? "sm" : "default"} onClick={() => input.current?.click()}>
				{label}
			</Button>
		</>
	);
}
