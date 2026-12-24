import { create } from "zustand";
import type { ExchangeMode } from "./components/exchange-dialog";

/** One dialog for the whole window, opened from menus, drops and shortcuts. */
export const useExchangeStore = create<{
	isOpen: boolean;
	mode: ExchangeMode;
	files: File[] | undefined;
	show: (args: { mode: ExchangeMode; files?: File[] }) => void;
	setOpen: (isOpen: boolean) => void;
}>((set) => ({
	isOpen: false,
	mode: "export",
	files: undefined,
	show: ({ mode, files }) => set({ isOpen: true, mode, files }),
	setOpen: (isOpen) => set(isOpen ? { isOpen } : { isOpen, files: undefined }),
}));
