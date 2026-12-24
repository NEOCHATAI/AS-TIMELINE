import { cn } from "@/utils/ui";
import type { StockItem } from "../types";

/** Who made it and under which licence. Opens its page in the browser. */
export function ItemCredit({ item }: { item: StockItem }) {
	const { author, licence, site, pageUrl } = item;
	return (
		<a
			href={pageUrl}
			target="_blank"
			rel="noreferrer"
			draggable={false}
			title={`${author}, ${licence.name}. Open on ${site}.`}
			className="text-muted-foreground hover:text-foreground flex min-w-0 items-center gap-1.5 text-[0.65rem] outline-none focus-visible:underline"
		>
			<span className="truncate">{author}</span>
			<span
				className={cn(
					"shrink-0 rounded-full px-1.5 py-px",
					licence.id === "by-sa" ? "bg-destructive/15 text-foreground" : "bg-accent",
				)}
			>
				{licence.name}
			</span>
		</a>
	);
}
