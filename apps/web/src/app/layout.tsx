import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import "./globals.css";
import "./glass.css";
import { HostAppearance } from "@/components/host-appearance";
import { Toaster } from "../components/ui/sonner";
import { TooltipProvider } from "../components/ui/tooltip";
import { AgentBridge } from "@/agent/agent-bridge";

export const metadata: Metadata = {
	title: "AS: TIMELINE",
	description: "Local video editor with an AI agent timeline",
	icons: { icon: "/favicon.ico" },
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" suppressHydrationWarning>
			<body className="font-sans antialiased">
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					enableSystem
					disableTransitionOnChange={true}
				>
					<div className="backdrop" aria-hidden="true" />
					<TooltipProvider>
						<Toaster />
						<AgentBridge />
						<HostAppearance />
						{children}
					</TooltipProvider>
				</ThemeProvider>
			</body>
		</html>
	);
}
