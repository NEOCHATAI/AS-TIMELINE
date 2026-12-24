"use client";

import {
	TAB_KEYS,
	tabs,
	type Tab,
	useAssetsPanelStore,
} from "@/components/editor/panels/assets/assets-panel-store";

/** The library's sections, always with their names: icons alone are a guessing game. */
export function TabBar() {
	const activeTab = useAssetsPanelStore((state) => state.activeTab);
	const setActiveTab = useAssetsPanelStore((state) => state.setActiveTab);

	const item = (key: Tab) => {
		const tab = tabs[key];
		return (
			<button
				key={key}
				type="button"
				role="tab"
				aria-selected={activeTab === key}
				className="rail-item"
				onClick={() => setActiveTab(key)}
			>
				<tab.icon />
				{tab.label}
			</button>
		);
	};

	return (
		<div
			role="tablist"
			aria-label="Library"
			aria-orientation="vertical"
			className="scrollbar-hidden flex w-[4.6rem] shrink-0 flex-col gap-0.5 overflow-y-auto p-1.5 pr-0"
		>
			{TAB_KEYS.filter((key) => key !== "settings").map(item)}
			<div className="mt-auto pt-1">{item("settings")}</div>
		</div>
	);
}
