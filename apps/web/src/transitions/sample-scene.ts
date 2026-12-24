// The second picture in transition thumbnails: an evening landscape, drawn
// rather than loaded, so it is ready at once and at any size.

type Paint = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A ridge line made of a few waves; `seed` picks which. */
const ridge = (x: number, seed: number) =>
	Math.sin(x * 5.1 + seed) * 0.5 + Math.sin(x * 11.7 + seed * 2.3) * 0.28 + Math.sin(x * 23.3 + seed * 4.1) * 0.12;

const HILLS = [
	{ base: 0.6, height: 0.1, color: "#c65a6b", seed: 1.2 },
	{ base: 0.7, height: 0.09, color: "#7d3b6e", seed: 4.4 },
	{ base: 0.8, height: 0.08, color: "#43265c", seed: 7.9 },
	{ base: 0.92, height: 0.06, color: "#1d1638", seed: 2.6 },
];

export function drawSampleScene(context: Paint, width: number, height: number): void {
	const sky = context.createLinearGradient(0, 0, 0, height * 0.75);
	sky.addColorStop(0, "#1f3f8f");
	sky.addColorStop(0.45, "#c5618f");
	sky.addColorStop(0.8, "#ff9e5e");
	sky.addColorStop(1, "#ffd58a");
	context.fillStyle = sky;
	context.fillRect(0, 0, width, height);

	const [sunX, sunY, radius] = [width * 0.64, height * 0.46, Math.min(width, height) * 0.11];
	const glow = context.createRadialGradient(sunX, sunY, radius * 0.6, sunX, sunY, radius * 3.4);
	glow.addColorStop(0, "rgba(255, 240, 190, 0.85)");
	glow.addColorStop(1, "rgba(255, 200, 140, 0)");
	context.fillStyle = glow;
	context.fillRect(0, 0, width, height);
	context.fillStyle = "#fff4cf";
	context.beginPath();
	context.arc(sunX, sunY, radius, 0, Math.PI * 2);
	context.fill();

	for (const { base, height: rise, color, seed } of HILLS) {
		context.fillStyle = color;
		context.beginPath();
		context.moveTo(0, height);
		for (let step = 0; step <= 96; step++) {
			const x = step / 96;
			context.lineTo(x * width, (base - ridge(x, seed) * rise) * height);
		}
		context.lineTo(width, height);
		context.fill();
	}
}
