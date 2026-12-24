// Light copies of videos ("proxies"): the preview plays them, exports never do.

import type { MediaAsset } from "@/media/types";

export type ProxyMode = "off" | "big" | "all";

/** Length of a light copy's shorter side. */
export const PROXY_SIDE = 540;
/** "Big" is more than full HD. */
const BIG_SIDE = 1080;

const shortSide = ({ width, height }: Pick<MediaAsset, "width" | "height">) => Math.min(width ?? 0, height ?? 0);

/** Whether the preview should have a light copy of this. */
export function wantsProxy({ asset, mode }: { asset: Pick<MediaAsset, "type" | "width" | "height" | "nested">; mode: ProxyMode }): boolean {
	if (mode === "off" || asset.type !== "video" || asset.nested) return false;
	return shortSide(asset) > (mode === "big" ? BIG_SIDE : PROXY_SIDE);
}

export function proxySize({ width, height }: { width: number; height: number }): { width: number; height: number } {
	const scale = Math.min(1, PROXY_SIDE / Math.min(width, height));
	const even = (length: number) => Math.max(2, Math.round((length * scale) / 2) * 2);
	return { width: even(width), height: even(height) };
}
