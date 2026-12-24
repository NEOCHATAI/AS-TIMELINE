// Colours to tell clips apart by. They only show on the timeline.

export interface ColorLabel {
	id: string;
	name: string;
	/** Dark enough for the white names on clips. */
	color: string;
}

export const COLOR_LABELS: readonly ColorLabel[] = [
	{ id: "red", name: "Red", color: "#c23b3b" },
	{ id: "orange", name: "Orange", color: "#b0560f" },
	{ id: "gold", name: "Gold", color: "#8a6d00" },
	{ id: "green", name: "Green", color: "#2f7d32" },
	{ id: "teal", name: "Teal", color: "#0f7a80" },
	{ id: "blue", name: "Blue", color: "#2b67c9" },
	{ id: "purple", name: "Purple", color: "#7a4fcb" },
	{ id: "pink", name: "Pink", color: "#bd3f7a" },
];

const COLORS = new Map(COLOR_LABELS.map(({ id, color }) => [id, color]));

export const labelColor = (id: string | undefined): string | undefined => (id === undefined ? undefined : COLORS.get(id));