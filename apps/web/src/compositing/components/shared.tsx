"use client";

import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";

/** Runs an action; when it can't be done, shows why. */
export function act(action: () => void, done?: string): void {
	try {
		action();
		if (done) toast.success(done);
	} catch (error) {
		toast.error(error instanceof Error ? error.message : "That didn't work.");
	}
}

export function ToggleRow({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: (isOn: boolean) => void }) {
	return (
		<div className="flex items-center justify-between gap-3">
			<span className="text-sm">{label}</span>
			<Switch checked={isOn} onCheckedChange={onChange} aria-label={label} />
		</div>
	);
}

export function Hint({ children }: { children: React.ReactNode }) {
	return <p className="text-muted-foreground text-xs">{children}</p>;
}
