import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import type { MediaAsset } from "@/media/types";
import type { MediaFacts } from "../export";
import { rateFromFloat } from "../time";

const STANDARD_RATES = [24_000 / 1001, 24, 25, 30_000 / 1001, 30, 48, 50, 60_000 / 1001, 60, 120_000 / 1001, 120];

const known = new WeakMap<File, Promise<MediaFacts>>();

/** Phones record at almost 30: other editors expect the rate they aimed for. */
function nearestRate(fps: number) {
	const standard = STANDARD_RATES.toSorted((a, b) => Math.abs(a - fps) - Math.abs(b - fps))[0];
	return rateFromFloat(Math.abs(standard - fps) / standard < 0.004 ? standard : fps) ?? undefined;
}

async function probe(file: File): Promise<MediaFacts> {
	const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
	try {
		const [duration, video, audio] = await Promise.all([
			input.computeDuration(),
			input.getPrimaryVideoTrack(),
			input.getPrimaryAudioTrack(),
		]);
		const packets = await video?.computePacketStats(200);
		return {
			duration,
			rate: packets && nearestRate(packets.averagePacketRate),
			audioChannels: audio?.numberOfChannels ?? 0,
			sampleRate: audio?.sampleRate,
		};
	} catch {
		// The export still works with what the project knows about the file.
		return {};
	} finally {
		input.dispose();
	}
}

function factsOf(file: File): Promise<MediaFacts> {
	const facts = known.get(file) ?? probe(file);
	known.set(file, facts);
	return facts;
}

export async function readMediaFacts(assets: MediaAsset[]): Promise<Map<string, MediaFacts>> {
	const facts = new Map<string, MediaFacts>();
	for (const { id, type, file } of assets) {
		if (type !== "image") facts.set(id, await factsOf(file));
	}
	return facts;
}
