import { useActionHandler } from "@/actions/use-action-handler";
import { useEditor } from "@/editor/use-editor";
import { shuttleBackward, shuttleForward, shuttleStop, toggleLooping } from "@/playback/actions";
import { attempt } from "@/playback/attempt";
import { clearMarks, extractMarked, liftMarked, markIn, markOut } from "./actions";

/** The keys for J-K-L playback and for the marked part. */
export function useRangeActions(): void {
	const editor = useEditor();
	useActionHandler("shuttle-forward", () => attempt(() => shuttleForward({ editor })), undefined);
	useActionHandler("shuttle-backward", () => attempt(() => shuttleBackward({ editor })), undefined);
	useActionHandler("shuttle-stop", () => attempt(() => shuttleStop({ editor })), undefined);
	useActionHandler("toggle-loop", () => attempt(() => toggleLooping({ editor })), undefined);
	useActionHandler("mark-in", () => attempt(() => markIn({ editor })), undefined);
	useActionHandler("mark-out", () => attempt(() => markOut({ editor })), undefined);
	useActionHandler("clear-marks", () => attempt(() => clearMarks({ editor })), undefined);
	useActionHandler("lift-marked", () => attempt(() => liftMarked({ editor })), undefined);
	useActionHandler("extract-marked", () => attempt(() => extractMarked({ editor })), undefined);
}
