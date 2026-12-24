// Lets the end-to-end tests reach the editor directly. Only in development and in
// builds made for testing (AS_TIMELINE_TEST=1), never in one that is given out.

import type { EditorCore } from "@/core";

export async function installAudioTestHook(editor: EditorCore): Promise<void> {
	const [actions, ear, audio, graph, mastering, plan] = await Promise.all([
		import("./actions"),
		import("./ear"),
		import("@/media/audio"),
		import("./engine/graph"),
		import("@/media/audio-mastering"),
		import("./engine/scene-audio"),
	]);
	const show = async (what: "mixer" | "clip", host: HTMLElement) => {
		const [{ createRoot }, { MixerPanel }, { ClipAudioTab }] = await Promise.all([
			import("react-dom/client"),
			import("./components/mixer-panel"),
			import("./components/clip-audio-tab"),
		]);
		const track = editor.scenes.getActiveScene().tracks.audio[0];
		const root = createRoot(host);
		root.render(
			what === "mixer" ? (
				<MixerPanel />
			) : (
				<ClipAudioTab element={track.elements[0]} trackId={track.id} />
			),
		);
		return () => root.unmount();
	};
	Object.assign(window, {
		__asTimelineAudio: { editor, show, ...actions, ...ear, ...audio, ...graph, ...mastering, ...plan },
	});
}
