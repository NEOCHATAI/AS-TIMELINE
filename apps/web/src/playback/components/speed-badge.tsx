import { useEditor } from "@/editor/use-editor";
import { speedLabel } from "../shuttle";

/** Says how fast it plays, when that isn't normal speed. */
export function SpeedBadge() {
	const speed = useEditor((e) => (e.playback.getIsPlaying() ? e.playback.getSpeed() : 1));
	if (speed === 1) return null;
	return (
		<span
			role="status"
			className="tabular bg-primary/20 text-foreground ml-2 rounded-full px-2 py-0.5 text-xs font-semibold"
			title={speed < 0 ? "Playing backwards" : "Playing fast"}
		>
			{speedLabel(speed)}
		</span>
	);
}
