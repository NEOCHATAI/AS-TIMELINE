/** "0:07", "12:40" */
export function formatSeconds({ seconds }: { seconds: number }): string {
	const whole = Math.max(1, Math.round(seconds));
	return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
