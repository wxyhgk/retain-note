/**
 * What 今天 (TodayDashboard.tsx) and the status line (StatusBar.tsx) are given of the Studio around them (main.ts gives
 * it, `provideToday`): how each thing they show is opened. Not given (a test, a window of its own): clicks do nothing.
 */
export type TodayHost = {
	/** A conversation of the AI panel shown (one waiting on the author, one at work). */
	openChat(id: string): void;
	/** A page opened. */
	openPage(slug: string): void;
	/** A calculation's page opened (at its block, where it can be). */
	openJob(slug: string, id: string): void;
	/** 设置 › AI › 记忆, at 整理's proposals. */
	openMemory(): void;
	/** 新建页面, 问 AI: what an empty day offers. */
	newPage(): void;
	askAi(): void;
};

let given: TodayHost | null = null;

export function provideToday(host: TodayHost): void {
	given = host;
}

const nothing = () => {};

export function todayHost(): TodayHost {
	return given ?? { openChat: nothing, openPage: nothing, openJob: nothing, openMemory: nothing, newPage: nothing, askAi: nothing };
}
