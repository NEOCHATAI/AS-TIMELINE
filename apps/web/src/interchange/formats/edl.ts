// CMX3600 edit decision lists. One video track plus sound, cuts, dissolves,
// wipes and constant speed (M2 lines). An EDL never states its frame rate or
// frame size, so ours leave a note that other editors skip over.

import { baseName, fileStem, pathFromUrl } from "../paths";
import {
	formatTimecode,
	framesToTicks,
	isDropFrameRate,
	isTimecode,
	ntscRate,
	parseTimecode,
	rateToFloat,
	ticksToFrames,
	timebaseOf,
	wholeRate,
} from "../time";
import { describeTransitionType, transitionFromName } from "../transition-names";
import {
	clipEnd,
	createClip,
	createTrack,
	ExchangeError,
	FREEZE_SPEED,
	hasTransform,
	type ExchangeClip,
	type ExchangeRate,
	type ExchangeTimeline,
	type ExchangeTrack,
} from "../types";
import { plural, wasWere, type Warnings } from "../warnings";
import { mediaById } from "../normalize";
import { markerColourFromName, markerColourName } from "./otio";
import { createIds, MediaPool, reportTransition, TrackSet } from "./shared";

const NOTE = "AS TIMELINE:";
const DEFAULT_START_SECONDS = 3600;
const MAX_SOUND_TRACKS = 2;

const cleanLine = (text: string) => text.replace(/[\r\n\t]+/g, " ").trim();

/** Tape names are 8 plain characters at most, and never the word for black. */
function reelNames(timeline: ExchangeTimeline): Map<string, string> {
	const names = new Map<string, string>();
	const taken = new Set(["BL", "AX"]);
	for (const media of timeline.media) {
		const base =
			(media.reel ?? fileStem(media.name))
				.normalize("NFKD")
				.replace(/[^a-z0-9_]/gi, "")
				.toUpperCase()
				.slice(0, 8) || "AX";
		let name = base;
		for (let index = 2; taken.has(name); index++) {
			name = `${base.slice(0, 8 - String(index).length)}${index}`;
		}
		taken.add(name);
		names.set(media.id, name);
	}
	return names;
}

export function writeEdl({
	timeline,
	warnings,
}: {
	timeline: ExchangeTimeline;
	warnings: Warnings;
}): string {
	const { rate } = timeline;
	const media = mediaById(timeline.media);
	const reels = reelNames(timeline);
	const base = timebaseOf(rate);
	const dropFrame = timeline.dropFrame && isDropFrameRate(rate);
	const startFrame =
		timeline.startTimecode > 0
			? ticksToFrames(timeline.startTimecode, rate)
			: (parseTimecode({ text: "01:00:00:00", rate, dropFrame }) ?? DEFAULT_START_SECONDS * base);
	const frames = (ticks: number) => ticksToFrames(ticks, rate);
	const timecode = (count: number) => formatTimecode({ frames: count, rate, dropFrame });
	const record = (ticks: number) => timecode(startFrame + frames(ticks));

	const lines = [
		`TITLE: ${cleanLine(timeline.name) || "Timeline"}`,
		`FCM: ${dropFrame ? "DROP FRAME" : "NON-DROP FRAME"}`,
		"",
	];
	let eventNumber = 0;
	const note = [
		`${NOTE} RATE ${rate.numerator}/${rate.denominator}`,
		`START ${timecode(startFrame)}`,
		...(timeline.size ? [`SIZE ${timeline.size.width}x${timeline.size.height}`] : []),
	].join(", ");

	const eventLine = ({
		reel,
		channel,
		edit = "C",
		length = "",
		source,
		recordIn,
		recordOut,
	}: {
		reel: string;
		channel: string;
		edit?: string;
		length?: string;
		source: [number, number];
		recordIn: string;
		recordOut: string;
	}) =>
		[
			String(eventNumber).padStart(3, "0"),
			` ${reel.padEnd(8)}`,
			channel.padEnd(5),
			edit.padEnd(4),
			length.padStart(3),
			`${timecode(source[0])} ${timecode(source[1])} ${recordIn} ${recordOut}`,
		].join(" ");

	const sourceOf = (clip: ExchangeClip): [number, number] => {
		const start = frames((media.get(clip.mediaId ?? "")?.timecodeStart ?? 0) + clip.sourceStart);
		return [start, start + Math.max(1, Math.round(frames(clip.duration) * clip.speed))];
	};
	const reelOf = (clip: ExchangeClip) => reels.get(clip.mediaId ?? "") ?? "AX";

	const comments = (clip: ExchangeClip) => {
		const file = media.get(clip.mediaId ?? "");
		return [
			`* FROM CLIP NAME: ${cleanLine(file?.name ?? clip.name)}`,
			...(file?.path && file.path !== file.name ? [`* SOURCE FILE: ${cleanLine(file.path)}`] : []),
		];
	};
	const motion = (clip: ExchangeClip) => {
		if (clip.speed === 1 && !clip.reversed) return [];
		const fps = clip.speed * base * (clip.reversed ? -1 : 1);
		const digits = Math.abs(fps).toFixed(Number.isInteger(Math.round(fps * 1e6) / 1e5) ? 1 : 3);
		return [
			`M2   ${reelOf(clip).padEnd(8)}       ${fps < 0 ? "-" : ""}${digits.padStart(digits.includes(".") ? digits.split(".")[1].length + 4 : 5, "0")}                ${timecode(sourceOf(clip)[0])}`,
		];
	};

	const writeTrack = ({ track, channel, extra }: { track: ExchangeTrack; channel: string; extra?: string }) => {
		for (const clip of track.clips) {
			if (!clip.enabled) {
				if (track.kind === "video") {
					warnings.count({
						key: "edl-off",
						describe: ({ count }) =>
							`${plural(count, "hidden clip")} ${wasWere(count)} left out: an EDL can't mark a clip as hidden.`,
					});
				}
				continue;
			}
			if (track.kind === "audio" && clip.audio?.muted) continue;
			if (track.kind === "audio" ? clip.audio?.volumeDb : clip.opacity < 1 || hasTransform(clip.transform)) {
				warnings.count({
					key: "edl-looks",
					describe: ({ count }) =>
						`Volume, size, position and opacity changes on ${plural(count, "clip")} were left out: an EDL only holds the cuts.`,
				});
			}
			const arriving = track.transitions.find(({ toId }) => toId === clip.id);
			const leaving = track.transitions.find(({ fromId, toId }) => fromId === clip.id && !toId);
			const source = sourceOf(clip);
			const fadeOut = leaving ? leaving.inOffset + leaving.outOffset : 0;
			const fadeOutFrames = frames(fadeOut);
			const shownEnd = clipEnd(clip) - fadeOut;
			const sourceEnd = source[1] - Math.round(fadeOutFrames * clip.speed);
			eventNumber++;
			if (arriving) {
				const from = track.clips.find(({ id }) => id === arriving.fromId);
				const tail = from ? sourceOf(from)[1] : 0;
				const { wipe, name } = describeTransitionType(arriving.type);
				lines.push(
					eventLine({
						reel: from ? reelOf(from) : "BL",
						channel,
						source: [tail, tail],
						recordIn: record(clip.start),
						recordOut: record(clip.start),
					}),
					eventLine({
						reel: reelOf(clip),
						channel,
						edit: wipe ? `W${String(wipe).padStart(3, "0")}` : "D",
						length: String(frames(arriving.inOffset + arriving.outOffset)).padStart(3, "0"),
						source: [source[0], sourceEnd],
						recordIn: record(clip.start),
						recordOut: record(shownEnd),
					}),
					`* EFFECT NAME: ${name.toUpperCase()}`,
					...(from ? [`* FROM CLIP NAME: ${comments(from)[0].slice(18)}`] : []),
					`* TO CLIP NAME: ${comments(clip)[0].slice(18)}`,
					...comments(clip).slice(1),
				);
			} else {
				lines.push(
					eventLine({
						reel: reelOf(clip),
						channel,
						source: [source[0], sourceEnd],
						recordIn: record(clip.start),
						recordOut: record(shownEnd),
					}),
					...comments(clip),
				);
			}
			if (extra) lines.push(extra);
			lines.push(...motion(clip));
			if (track.kind === "video") {
				for (const marker of timeline.markers) {
					if (marker.time < clip.start || marker.time >= clipEnd(clip)) continue;
					lines.push(
						`* LOC: ${record(marker.time)} ${markerColourName(marker.color).padEnd(7)} ${cleanLine([marker.name, marker.note].filter(Boolean).join(" - ")) || "Marker"}`,
					);
				}
			}
			if (eventNumber === 1) lines.push(`* ${note}`);
			if (leaving) {
				eventNumber++;
				lines.push(
					eventLine({
						reel: reelOf(clip),
						channel,
						source: [sourceEnd, sourceEnd],
						recordIn: record(shownEnd),
						recordOut: record(shownEnd),
					}),
					eventLine({
						reel: "BL",
						channel,
						edit: "D",
						length: String(fadeOutFrames).padStart(3, "0"),
						source: [0, fadeOutFrames],
						recordIn: record(shownEnd),
						recordOut: record(clipEnd(clip)),
					}),
					comments(clip)[0],
					...motion(clip),
				);
			}
			lines.push("");
		}
	};

	const [picture, ...overlays] = timeline.tracks.filter(({ kind }) => kind === "video");
	const extraClips = overlays.reduce((sum, { clips }) => sum + clips.length, 0);
	if (extraClips > 0) {
		warnings.add(
			`An EDL holds a single video track, so ${plural(extraClips, "clip")} on the tracks above it ${wasWere(extraClips)} left out.`,
		);
	}
	if (picture) {
		const titles = picture.clips.filter(({ title }) => title).length;
		if (titles > 0) {
			warnings.add(`${plural(titles, "title")} ${wasWere(titles)} left out: an EDL can't hold text.`);
		}
		writeTrack({
			track: { ...picture, clips: picture.clips.filter(({ title }) => !title) },
			channel: "V",
		});
	}
	// The main picture's own sound first, then music, then sound from overlays.
	const overlayLinks = new Set(overlays.flatMap(({ clips }) => clips.map(({ linkId }) => linkId)));
	const isFromOverlay = ({ clips }: ExchangeTrack) =>
		clips.every(({ linkId }) => linkId !== undefined && overlayLinks.has(linkId));
	const sounds = timeline.tracks
		.filter(
			({ kind, muted, clips }) =>
				kind === "audio" && !muted && clips.some((clip) => clip.enabled && !clip.audio?.muted),
		)
		.toSorted((a, b) => Number(isFromOverlay(a)) - Number(isFromOverlay(b)));
	for (const [index, track] of sounds.slice(0, MAX_SOUND_TRACKS).entries()) {
		writeTrack(
			index === 0
				? { track, channel: "AA" }
				: { track, channel: "NONE", extra: "AUD  3    4" },
		);
	}
	const extraSounds = sounds
		.slice(MAX_SOUND_TRACKS)
		.reduce((sum, { clips }) => sum + clips.length, 0);
	if (extraSounds > 0) {
		warnings.add(
			`An EDL holds two stereo sound tracks, so ${plural(extraSounds, "sound")} on the tracks below them ${wasWere(extraSounds)} left out.`,
		);
	}
	return `${lines.join("\r\n").trimEnd()}\r\n`;
}

const EVENT =
	/^(\d{1,6})\s+(\S+)\s+(\S+)\s+(C|D|W\w*|K\w*)\s+(?:(\d{1,4})\s+)?(\d\S*[:;]\S+)\s+(\d\S*[:;]\S+)\s+(\d\S*[:;]\S+)\s+(\d\S*[:;]\S+)/i;

interface EventLine {
	reel: string;
	channels: string;
	edit: string;
	length: number;
	times: [string, string, string, string];
}

interface EdlEvent {
	number: string;
	lines: EventLine[];
	comments: string[];
}

export const looksLikeEdl = (source: string) =>
	source
		.slice(0, 20_000)
		.split(/\r\n?|\n/)
		.some((line) => EVENT.test(line.trim()));

function parseEvents(source: string): { title?: string; dropFrame?: boolean; events: EdlEvent[] } {
	let title: string | undefined;
	let dropFrame: boolean | undefined;
	const events: EdlEvent[] = [];
	for (const raw of source.split(/\r\n?|\n/)) {
		const line = raw.trim();
		if (!line) continue;
		const event = EVENT.exec(line);
		if (event) {
			const [, number, reel, channels, edit, length, ...times] = event;
			const entry: EventLine = {
				reel,
				channels: channels.toUpperCase(),
				edit: edit.toUpperCase(),
				length: Number(length ?? 0),
				times: times as EventLine["times"],
			};
			const last = events.at(-1);
			// A dissolve is two lines with one number: the old clip, then the new.
			if (last?.number === number && last.lines.length === 1 && /^[DWK]/.test(entry.edit)) {
				last.lines.push(entry);
			} else {
				events.push({ number, lines: [entry], comments: [] });
			}
		} else if (/^TITLE:/i.test(line)) {
			title ??= line.slice(6).trim();
		} else if (/^FCM:/i.test(line)) {
			dropFrame ??= !/NON/i.test(line);
		} else {
			events.at(-1)?.comments.push(line);
		}
	}
	return { title, dropFrame, events };
}

function guessRate({
	events,
	dropFrame,
	fallback,
	warnings,
}: {
	events: EdlEvent[];
	dropFrame: boolean | undefined;
	fallback: ExchangeRate | undefined;
	warnings: Warnings;
}): ExchangeRate {
	const times = events.flatMap(({ lines }) => lines.flatMap((line) => line.times));
	const highest = Math.max(0, ...times.map((time) => Number(time.split(/[:;.]/).at(-1)) || 0));
	const drops = dropFrame || times.some((time) => time.includes(";"));
	const matches = (rate: ExchangeRate) =>
		highest < timebaseOf(rate) && (!drops || isDropFrameRate(rate));
	let rate: ExchangeRate;
	if (fallback && matches(fallback)) rate = fallback;
	else if (drops) rate = ntscRate(highest < 30 ? 30 : 60);
	else rate = wholeRate([24, 25, 30, 50, 60].find((base) => highest < base) ?? 60);
	warnings.add(
		`EDL files don't say their frame rate. This one was read as ${Number(rateToFloat(rate).toFixed(3))} fps; if clips drift, pick the right rate and open it again.`,
	);
	return rate;
}

const commentValue = (comments: string[], pattern: RegExp) => {
	for (const comment of comments) {
		const match = pattern.exec(comment);
		if (match) return match[1].trim() || undefined;
	}
	return undefined;
};

/** "AA/V", "B", "A2", "NONE" and so on: picture or not, and which channels. */
function readChannels({ channels, comments }: { channels: string; comments: string[] }): {
	picture: boolean;
	sounds: number[];
} {
	const sounds = new Set<number>();
	const text = channels.replace(/^NONE$/, "");
	if (text === "B") return { picture: true, sounds: [1] };
	for (const [, digits] of text.replaceAll("AA", "A1A2").matchAll(/A(\d*)/g)) {
		sounds.add(Number(digits || 1));
	}
	for (const comment of comments) {
		const match = /^AUD\s+([\d\s]+)$/i.exec(comment);
		for (const digit of match?.[1].trim().split(/\s+/) ?? []) sounds.add(Number(digit));
	}
	return { picture: text.includes("V"), sounds: [...sounds].sort((a, b) => a - b) };
}

export function readEdl({
	source,
	fallbackRate,
	forcedRate,
	warnings,
}: {
	source: string;
	/** Used when the file fits it, usually the open project's rate. */
	fallbackRate?: ExchangeRate;
	/** Used no matter what: the user picked it. */
	forcedRate?: ExchangeRate;
	warnings: Warnings;
}): ExchangeTimeline {
	const { title, dropFrame: fcm, events } = parseEvents(source);
	if (events.length === 0) throw new ExchangeError("This EDL has no edits in it.");
	const note = commentValue(events[0].comments, new RegExp(`^\\*\\s*${NOTE}(.*)$`)) ?? "";
	const noted = /RATE (\d+)\/(\d+)/.exec(note);
	const rate =
		forcedRate ??
		(noted && Number(noted[2]) > 0
			? { numerator: Number(noted[1]), denominator: Number(noted[2]) }
			: guessRate({ events, dropFrame: fcm, fallback: fallbackRate, warnings }));
	const dropFrame =
		isDropFrameRate(rate) &&
		(fcm ?? events.some(({ lines }) => lines.some(({ times }) => times.some((time) => time.includes(";")))));
	const toFrames = (text: string) => parseTimecode({ text, rate, dropFrame }) ?? 0;
	const usable = events.filter(({ lines }) => lines.every(({ times }) => times.every(isTimecode)));

	const firstRecord = Math.min(...usable.map(({ lines }) => toFrames(lines[0].times[2])));
	const notedStart = /START (\d\S+)/.exec(note)?.[1].replace(/,$/, "");
	const startFrame = notedStart ? toFrames(notedStart) : guessStart({ first: firstRecord, rate });
	const size = /SIZE (\d+)x(\d+)/.exec(note);

	const pool = new MediaPool();
	const nextId = createIds("clip");
	const tracks = new TrackSet();
	const markers: ExchangeTimeline["markers"] = [];
	/** The clip most recently placed on each channel, for dissolves. */
	const lastOn = new Map<string, ExchangeClip>();
	const ticks = (frames: number) => framesToTicks(frames, rate);

	for (const { lines, comments } of usable) {
		const main = lines[lines.length - 1];
		const isTransition = /^[DWK]/.test(main.edit) && main.length > 0;
		const [sourceIn, sourceOut, recordIn, recordOut] = main.times.map(toFrames);
		const { picture, sounds } = readChannels({ channels: main.channels, comments });
		const start = ticks(recordIn - startFrame);
		const duration = ticks(recordOut - recordIn);
		const isBlack = /^(BL|BLACK)$/i.test(main.reel);

		if (isBlack) {
			// Dissolving to black is the old clip fading out.
			const previous = lastOn.get("V");
			if (isTransition && picture && previous && Math.abs(clipEnd(previous) - start) < ticks(1)) {
				const length = ticks(Math.min(main.length, recordOut - recordIn));
				previous.duration += length;
				tracks.get({ kind: "video", order: 0 }).transitions.push({
					type: "fade",
					inOffset: length,
					outOffset: 0,
					fromId: previous.id,
				});
			}
			continue;
		}
		if (duration <= 0) continue;

		const toName = commentValue(comments, /^\*?\s*TO CLIP NAME:(.*)$/i);
		const fromName = commentValue(comments, /^\*?\s*FROM CLIP NAME:(.*)$/i);
		const file = commentValue(comments, /^\*?\s*(?:SOURCE FILE|FROM FILE|FROM CLIP|MEDIA FILE|CLIP PATH):(.*)$/i);
		const name = (lines.length > 1 ? toName : undefined) ?? fromName ?? toName ?? file ?? main.reel;
		const path = file && /[\\/]/.test(file) ? pathFromUrl(file) : undefined;
		const mediaName = path ? baseName(path) : name;
		const media = pool.add({
			key: path ?? `${main.reel}|${mediaName}`,
			name: mediaName,
			path,
			reel: main.reel === "AX" ? undefined : main.reel,
			kind: picture ? undefined : "audio",
		});

		const { speed, reversed } = readMotion({
			comments,
			reel: main.reel,
			base: timebaseOf(rate),
			sourceFrames: sourceOut - sourceIn,
			recordFrames: recordOut - recordIn,
		});
		const clip = createClip({
			id: nextId(),
			name,
			mediaId: media.id,
			start,
			duration,
			sourceStart: ticks(sourceIn),
			speed,
			reversed: reversed || undefined,
		});

		if (picture) {
			const track = tracks.get({ kind: "video", order: 0, name: "V1" });
			track.clips.push(clip);
			if (isTransition) {
				const previous = lines.length > 1 && !/^BL$/i.test(lines[0].reel) ? lastOn.get("V") : undefined;
				const effect = commentValue(comments, /^\*?\s*EFFECTS? NAME(?: IS|:)(.*)$/i);
				const { type, exact } = transitionFromName(
					effect ?? (main.edit.startsWith("W") ? "wipe" : "dissolve"),
				);
				if (!exact || main.edit.startsWith("K")) {
					reportTransition({ warnings, name: effect ?? main.edit });
				}
				track.transitions.push({
					type,
					inOffset: 0,
					outOffset: ticks(Math.min(main.length, recordOut - recordIn)),
					fromId: previous && Math.abs(clipEnd(previous) - start) < ticks(1) ? previous.id : undefined,
					toId: clip.id,
				});
			}
			lastOn.set("V", clip);
			for (const comment of comments) {
				const marker = /^\*?\s*LOC:\s*(\S+)\s+(\S+)\s*(.*)$/i.exec(comment);
				if (!marker || !isTimecode(marker[1])) continue;
				markers.push({
					time: Math.max(0, ticks(toFrames(marker[1]) - startFrame)),
					duration: 0,
					name: marker[3].trim(),
					color: markerColourFromName(marker[2]),
				});
			}
		}
		// Channels 1+2 and 3+4 are stereo pairs, so a pair is one sound.
		const pairs = new Set(sounds.map((channel) => Math.ceil(channel / 2)));
		for (const pair of pairs) {
			tracks.get({ kind: "audio", order: pair, name: `A${pair * 2 - 1}` }).clips.push({
				...clip,
				id: nextId(),
				audio: { volumeDb: 0, muted: false },
			});
		}
	}

	const found = tracks.list();
	return {
		name: title || "EDL",
		rate,
		dropFrame,
		size: size ? { width: Number(size[1]), height: Number(size[2]) } : undefined,
		startTimecode: ticks(startFrame),
		tracks: found.length > 0 ? found : [createTrack({ id: "track-1", kind: "video" })],
		markers,
		media: pool.list(),
	};
}

/** Programs start on the hour; a short offset after it is a gap, not the start. */
function guessStart({ first, rate }: { first: number; rate: ExchangeRate }): number {
	const base = timebaseOf(rate);
	const hour = parseTimecode({
		text: `${String(Math.floor(first / (base * 3600))).padStart(2, "0")}:00:00:00`,
		rate,
		dropFrame: isDropFrameRate(rate),
	}) ?? 0;
	const after = first - hour;
	return after >= 0 && after <= base * 60 ? hour : first;
}

function readMotion({
	comments,
	reel,
	base,
	sourceFrames,
	recordFrames,
}: {
	comments: string[];
	reel: string;
	base: number;
	sourceFrames: number;
	recordFrames: number;
}): { speed: number; reversed: boolean } {
	const motions = comments
		.map((comment) => /^M2\s+(.*?)\s+(-?[\d.]+)\s+(\d\d[:;]\d\d[:;]\d\d[:;]\d\d)$/i.exec(comment))
		.filter((match) => match !== null);
	const own = motions.find((match) => match[1] === reel) ?? (motions.length === 1 ? motions[0] : undefined);
	const measured = Math.abs(sourceFrames) / recordFrames;
	if (!own) {
		const isRetimed = Math.abs(sourceFrames - recordFrames) > 1 && sourceFrames > 0;
		return { speed: isRetimed ? measured : 1, reversed: false };
	}
	const stated = Number(own[2]) / base;
	const reversed = stated < 0;
	if (stated === 0) return { speed: FREEZE_SPEED, reversed: false };
	// The M2 speed is rounded, but so are the frames: trust it unless they differ.
	const agrees = Math.abs(Math.abs(stated) * recordFrames - Math.abs(sourceFrames)) <= Math.max(1.5, Math.abs(stated));
	return { speed: agrees || sourceFrames === 0 ? Math.abs(stated) : measured, reversed };
}
