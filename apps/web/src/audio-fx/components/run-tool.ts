import { toast } from "sonner";

/** Runs a one-click tool with a message while it works, and says plainly what came of it. */
export async function runTool({
	working,
	run,
}: {
	working: string;
	/** Returns the sentence to show when done. */
	run: (onProgress: (progress: number) => void) => Promise<string>;
}): Promise<void> {
	const id = toast.loading(working);
	let lastShown = 0;
	try {
		const message = await run((progress) => {
			const percent = Math.round(progress * 100);
			if (percent < lastShown + 5) return;
			lastShown = percent;
			toast.loading(`${working} ${percent}%`, { id });
		});
		toast.success(message, { id });
	} catch (error) {
		toast.error(error instanceof Error ? error.message : "That didn't work.", { id });
	}
}

export const formatLufs = (value: number | null) =>
	value === null ? "silent" : `${value.toFixed(1)} LUFS`;
