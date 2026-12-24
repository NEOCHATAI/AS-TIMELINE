import type { NextConfig } from "next";

// AS: TIMELINE ships as a fully static bundle loaded from disk by the desktop
// shell. There is no Next.js server at runtime.
const nextConfig: NextConfig = {
	output: "export",
	trailingSlash: true,
	reactStrictMode: true,
	productionBrowserSourceMaps: false,
	compiler: {
		removeConsole:
			process.env.NODE_ENV === "production"
				? { exclude: ["error", "warn"] }
				: false,
	},
	images: { unoptimized: true },
	// "1" adds the hook of the sound tests. Written in, so other builds drop it.
	env: { AS_TIMELINE_TEST: process.env.AS_TIMELINE_TEST ?? "" },
	// Set by a script that has just run `tsc` itself; checking twice takes minutes.
	typescript: { ignoreBuildErrors: process.env.AS_TIMELINE_TYPES_CHECKED === "1" },
};

export default nextConfig;
