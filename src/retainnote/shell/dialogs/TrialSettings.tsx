import { useEffect, useState } from 'react';
import { Clock, FlaskConical } from '@blog/icons/index.ts';

import { t } from '@blog/i18n/index.mjs';
import { Switch } from '@retainnote/ui/switch';
import { runTrial, saveTrial, trialShown, type ReachRun, type TrialShown } from '../../api/reach';
import { Latest, RUNNING_EVERY, RunLine, TimeInput, when } from './BriefSettings';
import { errorText, Status } from './Frame';
import { SettingRow, SettingsGroup } from './settings-parts';

/** How the last trial went, in a line. */
function trialLine(run: ReachRun | null, running: boolean): string {
	if (running) return t('正在试用，要几分钟…');
	if (!run) return t('还没有试用过。');
	const at = when(run.started);
	if (run.status === 'running') return t('上次：{when}，没做完（RetainNote 关了）', { when: at });
	if (run.status === 'failed') return t('上次：{when}，没成功：{error}', { when: at, error: run.error });
	return t('上次：{when}，做了 {count} 件事，新问题 {problems} 个', { when: at, count: run.tried ?? 0, problems: run.problems ?? 0 });
}

/** 设置 › 自动帮你做 › AI 每天试用 (server/notify/daily-trial.mjs): on or off, when, how the last went, one now, the latest report read here. */
export function TrialSettings() {
	const [trial, setTrial] = useState<TrialShown | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });
	const failed = (error: unknown, fallback: string) => setStatus({ text: errorText(error, fallback), error: true });
	const change = (changed: Parameters<typeof saveTrial>[0]) =>
		void saveTrial(changed).then(
			(shown) => (setTrial(shown), setStatus({ text: t('已保存'), error: false })),
			(error: unknown) => failed(error, t('没能保存')),
		);

	useEffect(() => {
		trialShown().then(setTrial, (error: unknown) => failed(error, t('读不到试用的设置')));
	}, []);
	useEffect(() => {
		if (!trial?.running) return;
		const timer = window.setTimeout(() => void trialShown().then(setTrial, () => {}), RUNNING_EVERY);
		return () => window.clearTimeout(timer);
	}, [trial]);

	return (
		<div id="trial-settings" className="grid gap-4">
			{trial && (
				<SettingsGroup>
					<SettingRow
						id="trial-on"
						icon={FlaskConical}
						title={t('AI 每天试用')}
						about={trial.model ? t('用 {service} 的 {model}，每天最多 3 件事、150 万 tokens。', { service: trial.model.service, model: trial.model.model }) : t('要一个填了 key 的服务作便宜的模型（见这一页开头），面板里的 AI 不行。')}
					>
						<Switch checked={trial.on} aria-label={t('AI 每天试用')} onCheckedChange={(on) => change({ on })} />
					</SettingRow>
					<SettingRow icon={Clock} title={t('几点')}>
						<TimeInput id="trial-at" label={t('几点')} value={trial.at} onChange={(at) => change({ at })} />
					</SettingRow>
					<RunLine
						id="trial"
						line={trialLine(trial.lastRun, trial.running)}
						tone={trial.running ? 'busy' : !trial.lastRun ? 'off' : trial.lastRun.status === 'failed' ? 'error' : 'ok'}
						action={trial.running ? t('试用中…') : t('现在试用一次')}
						disabled={!trial.model || trial.running}
						onRun={() => void runTrial().then(setTrial, (error: unknown) => failed(error, t('没能开始')))}
					>
						<Latest id="trial" kept={trial.latest} label={t('看最近一份报告')} />
					</RunLine>
				</SettingsGroup>
			)}
			<Status id="trial-settings-status" {...status} />
		</div>
	);
}
