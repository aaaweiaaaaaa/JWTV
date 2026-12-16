import type { AnnouncementConfig } from "../types/announcementConfig";

export const announcementConfig: AnnouncementConfig = {
	// 公告标题，留空则走i18n默认标题
	title: "听见 · 记录 · 思考",

	// 公告内容
	content: "打开AI 总结，带着自己的问题重读一场访谈。",

	// 是否允许用户关闭公告
	closable: true,

	link: {
		// 启用链接
		enable: true,
		// 链接文本
		text: "进入工作台",
		// 链接 URL
		url: "/digest/",
		// 内部链接
		external: false,
	},
};
