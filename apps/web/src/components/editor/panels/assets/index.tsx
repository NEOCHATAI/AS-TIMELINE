"use client";

import { type Tab, useAssetsPanelStore } from "@/components/editor/panels/assets/assets-panel-store";
import { TabBar } from "./tabbar";
import { Captions } from "@/subtitles/components/assets-view";
import { MediaView } from "./views/assets";
import { SettingsView } from "./views/settings";
import { StickersView } from "@/stickers/components/assets-view";
import { TextView } from "@/text/components/assets-view";
import { EffectsView } from "@/effects/components/assets-view";
import { LooksView } from "@/grading/components/looks-view";
import { ScriptView } from "@/script-edit/components/script-view";
import { SpeechView } from "@/speech/components/speech-view";
import { StockView } from "@/stock/components/stock-view";
import { TemplatesView } from "@/templates/components/templates-view";
import { TransitionsView } from "@/transitions/components/assets-view";

export function AssetsPanel() {
	const { activeTab } = useAssetsPanelStore();

	const viewMap: Record<Tab, React.ReactNode> = {
		media: <MediaView />,
		stock: <StockView />,
		templates: <TemplatesView />,
		text: <TextView />,
		stickers: <StickersView />,
		effects: <EffectsView />,
		transitions: <TransitionsView />,
		looks: <LooksView />,
		captions: <Captions />,
		script: <ScriptView />,
		speech: <SpeechView />,
		settings: <SettingsView />,
	};

	return (
		<div className="panel flex h-full overflow-hidden" data-testid="library">
			<TabBar />
			<div className="min-w-0 flex-1 overflow-hidden">{viewMap[activeTab]}</div>
		</div>
	);
}
