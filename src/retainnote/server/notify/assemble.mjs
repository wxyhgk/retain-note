import { resolve } from 'node:path';
import { codeCache } from '../own-names.mjs';

import { chatsRootOf } from '../../../articles/bundle-paths.mjs';
import { AiMessages } from './ai-messages.mjs';
import { automationNotice } from './automation-notices.mjs';
import { DailyBrief, scheduledToday, waitingIn } from './daily-brief.mjs';
import { FollowUps } from './follow-ups.mjs';
import { InterestFinder } from './interest-finder.mjs';
import { NoticeInbox } from './notice-inbox.mjs';
import { Notifier } from './notifier.mjs';
import { Assistant, untoldNotices } from './assistant.mjs';
import { QQLink } from './qq-link.mjs';
import { TelegramLink } from './telegram-link.mjs';
import { SessionNotices } from './session-notices.mjs';
import { DailyTrial } from '../trial/daily-trial.mjs';

/**
 * The notices put together (src/retainnote/server/modules/ai.mjs hands them to the AI: ai/assemble.mjs's `notices`, whose
 * shape, `Notices`, is the AI's): 消息 (inbox), what is sent to the author where they are (notifier), what an AI tells
 * them itself; the 助手 and its channels (QQ, Telegram); 每天简报 and 论文推荐.
 *
 * In two steps, as the AI is made: what its conversations tell as they go (a turn begun, over; a scheduled task's run
 * ended) made first, here; what needs the conversations themselves (the 助手, the channels, the briefs) once they are
 * made (`connect`).
 *
 * @param {{
 *   projectRoot: string,
 *   blogRoot: string,
 *   settingsFile: string,
 *   testing: boolean,
 *   warn: (message: string) => void,
 *   automating: Set<string>,
 *   fromPhone: Set<string>,
 * }} where `automating`: the conversations a scheduled task's run goes on in (told of by the task, not again here);
 * `fromPhone`: those whose turn was asked from the phone (QQ, Telegram: the 助手 adds them), their end told there.
 * @returns {import('../ai/assemble.mjs').Notices}
 */
export function assembleNotify({ projectRoot, blogRoot, settingsFile, testing, warn, automating, fromPhone }) {
	// 主动告诉你: what the RetainNote tells the author of itself, at the Mac by the page, away by their channels (QQ);
	// what was sent kept (its keys) in the RetainNote's cache, so a restart does not say it again.
	// 消息: each of them kept for the author to read in the RetainNote, beside the conversations (chats/notices.json, out
	// of git), followed by the page (/events).
	const inbox = new NoticeInbox({ file: resolve(chatsRootOf(blogRoot), 'notices.json') });
	const notifier = new Notifier({ settingsFile, sentFile: codeCache(projectRoot, 'notify-sent.json'), inbox });
	// What an AI writes to the author itself (tell_author), kept from being too many.
	const aiMessages = new AiMessages({ notifier });
	// Of the AI panel's conversations: a turn over, the AI waiting for leave or an answer (session-notices.mjs); the
	// conversations a scheduled task's run goes on in are told of by the task.
	const sessionNotices = new SessionNotices({ notifier, automating, fromQQ: fromPhone });
	const said = (error) => (error instanceof Error ? error.message : String(error));

	return {
		notifier,
		inbox,
		// The notices put in the conversation since it last spoke (the 助手's: assistant.mjs), told once.
		beforeTurn: (session) => untoldNotices(session),
		turnOver: (session) => sessionNotices.turnOver(session),
		changed: (session, event) => sessionNotices.changed(session, event),
		// A run that found something, or failed, told the author where they are ([quiet]: not; automation-notices.mjs).
		automationEnded: (task, run, outcome) => {
			const notice = automationNotice(task, run, outcome);
			if (notice) void notifier.send(notice);
		},
		connect({ conversations, panel, agentSettings, chatLibrary, memory, automations }) {
			// 助手: the one conversation the author speaks to from their phone (QQ, Telegram; WeChat… later) or from its page in
			// the left column; every notice of 消息 put in it as it comes (inbox). Marked in the chat library (chatLibrary),
			// listed apart.
			const dailyBrief = new DailyBrief({ settingsFile, chatsRoot: chatsRootOf(blogRoot), blogRoot, memory, notifier, waiting: () => waitingIn(conversations), scheduled: (now) => scheduledToday(automations, now), localOnly: testing });
			const followUps = new FollowUps({ root: chatsRootOf(blogRoot), blogRoot, conversations, chatLibrary, memory, automations, dailyBrief, inbox, notifier });
			const assistant = new Assistant({ settingsFile, notifier, conversations, panel, agentSettings, chatLibrary, inbox, asking: fromPhone, followUps });
			// QQ and Telegram (设置 › 连接 › QQ、Telegram 和主动消息): the author's bots, each a channel of the notices and a way to
			// talk to the AI from the phone; connected once the server listens. The browser tests' speak only to stand-ins on
			// this machine.
			const qq = new QQLink({ settingsFile, assistant, localOnly: testing });
			const telegram = new TelegramLink({ settingsFile, assistant, localOnly: testing });
			// 每天简报 and 论文推荐: each morning (or week), of the cheap model, sent by the notifier when the author is
			// away; kept beside the conversations (chats/briefs/, chats/found/, their state in chats/*.json: out of git). Not
			// on their own in the browser tests (by hand only, of stand-ins on this machine).
			const interestFinder = new InterestFinder({ settingsFile, chatsRoot: chatsRootOf(blogRoot), blogRoot, memory, notifier, localOnly: testing });
			// AI 每天试用: the AI tried in notebooks made for it, its reports in the RetainNote's cache.
			const dailyTrial = new DailyTrial({ settingsFile, folder: codeCache(projectRoot, 'ai-trial'), localOnly: testing });
			return {
				parts: { notifier, inbox, aiMessages, assistant, qq, telegram, dailyBrief, interestFinder, dailyTrial },
				// Where a conversation's files may be sent (capabilities/files.mjs): the bound QQ, 消息.
				delivery: { qq, inbox },
				start() {
					void qq.start().catch((error) => warn(`qq: ${said(error)}`));
					void telegram.start().catch((error) => warn(`telegram: ${said(error)}`));
					if (!testing) {
						followUps.start(warn);
						dailyBrief.start();
						interestFinder.start();
						dailyTrial.start();
					}
				},
				stop() {
					followUps.stop();
					dailyBrief.stop();
					interestFinder.stop();
					dailyTrial.stop();
					notifier.stop();
					qq.stop();
					telegram.stop();
					assistant.stop();
					sessionNotices.stop();
				},
			};
		},
	};
}
