import { Button } from "@/components/ui/button";
import { useEditor } from "@/editor/use-editor";
import { attempt } from "@/playback/attempt";
import { markIn, markOut } from "../actions";

/** Marks where a part starts or ends, at the playhead. */
export function MarkButton({ side }: { side: "in" | "out" }) {
	const editor = useEditor();
	const label = side === "in" ? "Mark the start of a part" : "Mark the end of a part";
	const mark = side === "in" ? markIn : markOut;
	return (
		<Button variant="ghost" size="icon" onClick={() => attempt(() => mark({ editor }))} title={label} aria-label={label}>
			<svg
				viewBox="0 0 20 20"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.8"
				strokeLinecap="round"
				strokeLinejoin="round"
				aria-hidden="true"
			>
				<path d={side === "in" ? "M12 4H8v12h4" : "M8 4h4v12H8"} />
			</svg>
		</Button>
	);
}
