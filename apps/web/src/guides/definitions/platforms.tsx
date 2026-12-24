import { FaInstagram, FaSnapchat, FaTiktok, FaYoutube } from "react-icons/fa6";
import type { GuideDefinition } from "@/guides/types";
import { TikTokLayout } from "./tiktok-layout";

const LOGOS = {
	"tiktok.com": FaTiktok,
	"instagram.com": FaInstagram,
	"youtube.com": FaYoutube,
	"snapchat.com": FaSnapchat,
} as const;

function PlatformLogo({
	domain,
	className = "size-4",
}: {
	domain: keyof typeof LOGOS;
	className?: string;
}) {
	const Logo = LOGOS[domain];
	return <Logo aria-hidden="true" className={className} />;
}

function PlatformGuidePreview({ domain }: { domain: keyof typeof LOGOS }) {
	return <PlatformLogo domain={domain} />;
}

function platformGuide({
	id,
	label,
	domain,
}: {
	id: string;
	label: string;
	domain: keyof typeof LOGOS;
}): GuideDefinition {
	return {
		id,
		label,
		renderPreview: () => <PlatformGuidePreview domain={domain} />,
		renderTriggerIcon: () => <PlatformLogo domain={domain} />,
		renderOverlay: () => null,
	};
}

export const tiktokGuide: GuideDefinition = {
	...platformGuide({ id: "tiktok", label: "TikTok", domain: "tiktok.com" }),
	renderOverlay: () => <TikTokLayout />,
};
export const igReelsGuide = platformGuide({
	id: "ig-reels",
	label: "Reels",
	domain: "instagram.com",
});
export const ytShortsGuide = platformGuide({
	id: "yt-shorts",
	label: "Shorts",
	domain: "youtube.com",
});
export const spotlightGuide = platformGuide({
	id: "spotlight",
	label: "Spotlight",
	domain: "snapchat.com",
});
