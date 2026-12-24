import { GlKit } from "./gl-kit";

/** Browsers allow only so many graphics contexts, so the passes on clip pictures share one. */
export const pictureKit = new GlKit();
