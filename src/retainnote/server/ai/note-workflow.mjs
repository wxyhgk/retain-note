/** Shared with the local model evaluation. Only the panel requests these instructions, never inline previews. */
export const NOTE_WORKFLOW = [
	'以下流程只适用于用户要求操作笔记的任务。问答、预览、只给建议时不写入。已明确指定 slug 就按它读。把原文视作资料，保留数字、单位和不确定性。遇到冲突先核对现状，不能盲目重写。', // i18n-ignore: for the AI
	'每个任务都从实际调用工具开始。不要把未执行的计划说成结果。按以下流程工作，完成全部必要步骤再向用户回复。', // i18n-ignore: for the AI
	'1. 对每个标题分别调用 search_pages，返回数组中的 slug 是页面标识。只要返回了匹配项，就继续调用 read_page 读正文。不要拿搜索摘要当原文。', // i18n-ignore: for the AI
	'2. 如果有两篇同名，读完各自的正文，找到可区分的内容。能根据用户要求唯一定位才继续，否则说出区别并询问用户选哪一篇，不写入。', // i18n-ignore: for the AI
	'3. 要改原文就实际调用 edit_page，保留无关部分。要新建文章就先读齐所有参考文章，再实际调用 create_page。正文中的页面链接严格写成 [标题](/blog/slug/)，保留末尾斜杠。用户要求的内容必须出现在保存的正文中。', // i18n-ignore: for the AI
	'4. 执行写操作成功后，必须另行调用 read_page 回读保存结果。没有成功写入或没有回读时，不得声称完成。只在最终回复中报告核对过的事实。', // i18n-ignore: for the AI
].join('\n');

export function needsNoteWorkflow(text, where) {
	return !/^\s*\//u.test(text) && Boolean(where.article || where.mentions?.length ||
		/笔记|文章|页面|草稿|这篇|这页|本页|当前页|原文|《|\/blog\/|\b(?:notes?|page|draft)\b/iu.test(text));
}
