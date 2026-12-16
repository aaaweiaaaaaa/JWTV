import type { BackgroundWallpaperConfig } from "@/types/backgroundWallpaper";
import jwMedia from "./jwMedia.json";
export const backgroundWallpaper: BackgroundWallpaperConfig = {
    mode: "banner",
    playerEnable: false,
    src: { desktop: jwMedia.bannerDesktop, mobile: jwMedia.bannerMobile },
    common: {
        dimOpacity: 0.2,
        homeText: {
            enable: true,
            title: "JW的播客整理",
            titleSize: "clamp(2rem, 5vw, 4.5rem)",
            subtitle: ["商业、技术与人生选择，回到长谈发生的现场。"],
            subtitleSize: "clamp(1rem, 2vw, 1.5rem)",
            typewriter: { enable: false, speed: 100, deleteSpeed: 50, pauseTime: 2800 },
            linksEnable: false,
        },
        carousel: { enable: false },
        waves: { enable: { desktop: false, mobile: false } },
        gradient: { enable: { desktop: false, mobile: false }, height: "10%" },
    },
    banner: {
        position: "center",
        postInfo: { mode: "description" },
        navbar: { transparentMode: "semi", blur: 5 },
    },
};
