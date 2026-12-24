"use client";

import dynamic from "next/dynamic";
import { useExchangeStore } from "../exchange-store";

// The converters are large and rarely needed: loaded on first use.
const ExchangeDialog = dynamic(() => import("./exchange-dialog").then((module) => module.ExchangeDialog), { ssr: false });

export function ExchangeHost() {
	const { isOpen, mode, files, setOpen } = useExchangeStore();
	return isOpen ? <ExchangeDialog isOpen onOpenChange={setOpen} initialMode={mode} initialFiles={files} /> : null;
}
