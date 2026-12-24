// Fonts every template may use. All are Google fonts the app can load, and each has
// an installed look-alike in text/font-loading.ts for when there is no network.
export const FONT = {
	sans: "Inter",
	wide: "Montserrat",
	round: "Poppins",
	grotesk: "Space Grotesk",
	poster: "Anton",
	tall: "Bebas Neue",
	condensed: "Barlow Condensed",
	serif: "Playfair Display",
	display: "DM Serif Display",
	black: "Archivo Black",
	mono: "Space Mono",
	pixel: "Press Start 2P",
	tech: "Orbitron",
	comic: "Bangers",
	hand: "Caveat",
	bold: "Russo One",
} as const;

export const INK = "#0b0d12";
export const PAPER = "#f6f3ec";
export const WHITE = "#ffffff";
export const SOFT = "#c5ccd8";

/** Keeps light text readable on any footage without looking like a shadow. */
export const LIFT = {
	"shadow.enabled": true,
	"shadow.color": "#000000",
	"shadow.opacity": 45,
	"shadow.distance": 2,
	"shadow.blur": 18,
} as const;
