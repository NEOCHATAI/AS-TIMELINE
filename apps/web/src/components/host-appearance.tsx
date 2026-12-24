"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";
import { getHost } from "@/agent/host";

/** Keeps the Windows caption buttons readable in both themes. */
export function HostAppearance() {
	const { resolvedTheme } = useTheme();

	useEffect(() => {
		getHost()?.setAppearance(resolvedTheme === "dark");
	}, [resolvedTheme]);

	return null;
}
