import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5">
			<span>{label}</span>
			{children}
		</div>
	);
}

export function Picker<T extends string>({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value: T;
	options: ReadonlyArray<{ value: T; label: string }>;
	onChange: (value: T) => void;
}) {
	return (
		<Select value={value} onValueChange={(next) => onChange(next as T)}>
			<SelectTrigger aria-label={label} className="w-fit">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{options.map((option) => (
					<SelectItem key={option.value} value={option.value}>
						{option.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

export function Problem({ children }: { children: ReactNode }) {
	return (
		<p role="alert" className="text-destructive text-xs leading-relaxed select-text">
			{children}
		</p>
	);
}
