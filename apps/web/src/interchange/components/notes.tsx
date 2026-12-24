import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon } from "@hugeicons/core-free-icons";

/** What a conversion left out, in full sentences. */
export function Notes({ title, notes }: { title: string; notes: string[] }) {
	if (notes.length === 0) return null;
	return (
		<section className="bg-caution/10 rounded-xl p-3 text-sm" aria-label={title}>
			<h3 className="flex items-center gap-2 font-medium">
				<HugeiconsIcon icon={Alert02Icon} className="text-caution size-4 shrink-0" />
				{title}
			</h3>
			<ul className="text-muted-foreground mt-1.5 flex list-disc flex-col gap-1 pl-10">
				{notes.map((note) => (
					<li key={note}>{note}</li>
				))}
			</ul>
		</section>
	);
}
