import { ClipStream, learnNoise } from "../clip-stream";
import type { NoiseProfile } from "../dsp/denoise";
import type { AudioFilePool } from "./file-source";
import type { ClipPlan } from "./plan";

const MAX_PROFILES = 64;
const profiles = new Map<string, Promise<NoiseProfile>>();

/** What a clip's background noise sounds like, learnt once per clip and trim. */
function noiseFor({ clip, files }: { clip: ClipPlan; files: AudioFilePool }): Promise<NoiseProfile> {
	const { timing, file } = clip;
	const from = timing.sourceTimeAt(0);
	const to = timing.sourceTimeAt(timing.end - timing.clipStart);
	const key = `${file.key}:${file.backwardsFrom ?? ""}:${from.toFixed(2)}:${to.toFixed(2)}`;
	const known = profiles.get(key);
	if (known) return known;
	const learning = files.open(file).then(async (source) => {
		try {
			return await learnNoise({ timing, source });
		} finally {
			source.dispose();
		}
	});
	profiles.set(key, learning);
	learning.catch(() => profiles.delete(key));
	const oldest = profiles.keys().next().value;
	if (profiles.size > MAX_PROFILES && oldest !== undefined) profiles.delete(oldest);
	return learning;
}

/** Null when the clip's file has no sound that can be read. */
export async function openClip({
	clip,
	files,
	sampleRate,
}: {
	clip: ClipPlan;
	files: AudioFilePool;
	sampleRate: number;
}): Promise<ClipStream | null> {
	try {
		const noise = clip.sound.peak.denoise > 0 ? await noiseFor({ clip, files }) : undefined;
		const source = await files.open(clip.file);
		return new ClipStream({ timing: clip.timing, sound: clip.sound, source, noise, sampleRate });
	} catch (error) {
		console.warn("Could not read a clip's audio:", error);
		return null;
	}
}
