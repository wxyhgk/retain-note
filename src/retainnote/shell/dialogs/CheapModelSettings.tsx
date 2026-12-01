import { useEffect, useState } from 'react';
import { ArrowRight, Bot, Box, FlaskConical, KeyRound, LoaderCircle, RefreshCw, Route, ShieldAlert } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { NativeSelect, NativeSelectOption } from '@retainnote/ui/native-select';
import { cheapAgentModels, cheapShown, saveCheap, testCheap, type CheapChoice, type CheapNow, type CheapShown } from '../../api/cheap-model';
import { errorText, Status } from './Frame';
import { SettingRow, SettingsGroup, StateLine } from './settings-parts';

type Use = CheapChoice['use'];

/** What the cheap model is now, in a few words: its name and model, or why there is none. */
export function cheapNowText(now: CheapNow): string {
	if (now.ready) return now.label;
	switch (now.why) {
		case 'not-local':
			return t('测试服务器只问本机的模型');
		case 'no-model':
			return t('{name} 还没有选模型', { name: now.name });
		case 'agent-off':
			return t('{name} 在 AI 面板里关着', { name: now.name });
		case 'no-agent':
			return t('{name} 现在问不了', { name: now.name });
		default:
			return now.use === 'service' ? t('这个服务的 key 不在了') : t('还没有便宜的模型');
	}
}

/**
 * The AI first offered when AI 面板里的 AI is chosen: DeepSeek on the author's account, else OpenCode's free models, else
 * the first on besides pi (whose key would be a service of its own), else pi.
 */
const firstAgent = (agents: CheapShown['agents']) => ['deepseek-harness', 'opencode'].find((id) => agents.some((agent) => agent.id === id)) ?? agents.find((agent) => agent.id !== 'pi')?.id ?? 'pi';

/**
 * 设置 › 自动帮你做 › 便宜的模型 (server/ai/cheap-model.mjs): which model the RetainNote's own small jobs ask — 自动 (DeepSeek's
 * fast one with a DeepSeek key), a service the author has a key for and a model of it (chosen or typed), or one of the AI
 * panel's AIs (asked once in a session that only reads) and its model — what it is now, 测试一下 (a word asked: what it
 * said and how long it took); a service or an AI of the panel: a line that these jobs send it pieces of the
 * conversations. `onKey`: to 设置 › AI, to give a key.
 */
export function CheapModelSettings({ onKey }: { onKey(): void }) {
	const [shown, setShown] = useState<CheapShown | null>(null);
	const [use, setUse] = useState<Use>('auto');
	const [model, setModel] = useState('');
	const [models, setModels] = useState<Array<{ value: string; name: string }> | null>(null);
	const [listing, setListing] = useState(false);
	const [testing, setTesting] = useState(false);
	const [tried, setTried] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
	const [status, setStatus] = useState({ text: '', error: false });

	const took = (next: CheapShown) => {
		setShown(next);
		setUse(next.choice.use);
		setModel(next.choice.use === 'auto' ? '' : next.choice.model);
	};
	useEffect(() => {
		cheapShown().then(took, (error: unknown) => setStatus({ text: errorText(error, t('读不到便宜的模型的设置')), error: true }));
	}, []);

	const save = (choice: Parameters<typeof saveCheap>[0]) =>
		void saveCheap(choice).then(
			(saved) => {
				took(saved);
				setTried(null);
				setStatus({ text: t('已保存'), error: false });
			},
			(error: unknown) => setStatus({ text: errorText(error, t('没能保存')), error: true }),
		);

	/** The models of the AI chosen (it is begun for this: a few seconds). */
	const list = (agent: string) => {
		setListing(true);
		setModels(null);
		cheapAgentModels(agent).then(
			(found) => setModels(found.models),
			(error: unknown) => setStatus({ text: errorText(error, t('没能列出它的模型')), error: true }),
		).finally(() => setListing(false));
	};

	if (!shown) return <Status id="cheap-model-status" {...status} />;
	const { choice, now, services, agents } = shown;
	const service = choice.use === 'service' ? services.find((entry) => entry.id === choice.service) : undefined;
	const agent = choice.use === 'agent' ? choice.agent : '';

	const chooseUse = (next: Use) => {
		setUse(next);
		setTried(null);
		if (next === 'auto') save({ use: 'auto' });
		else if (next === 'service' && services[0]) save({ use: 'service', service: services[0].id });
		else if (next === 'agent') {
			const first = firstAgent(agents);
			save({ use: 'agent', agent: first });
			list(first);
		}
	};
	const saveModel = () => {
		if (choice.use === 'service' && model.trim() !== choice.model) save({ use: 'service', service: choice.service, model: model.trim() });
	};
	const tryIt = () => {
		setTesting(true);
		setTried(null);
		testCheap().then(
			(said) => setTried({ text: t('「{answer}」· {seconds} 秒', { answer: said.answer || '…', seconds: (said.ms / 1000).toFixed(1) }), tone: 'ok' }),
			(error: unknown) => setTried({ text: errorText(error, t('没能问它')), tone: 'error' }),
		).finally(() => setTesting(false));
	};
	const noKey = !now.ready && (now.use === 'auto' || now.use === 'service') && now.why !== 'not-local';
	// The models of the AI chosen: those listed, else the one saved (a name for it), the AI's own first.
	const agentModels = models ?? (choice.use === 'agent' && choice.model ? [{ value: choice.model, name: choice.modelName || choice.model }] : []);

	return (
		<div id="cheap-model-settings" className="grid gap-2">
			<div id="cheap-model-line" data-ready={now.ready ? 'true' : 'false'} data-use={now.use} className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1">
				<StateLine tone={now.ready ? 'ok' : now.why === 'not-local' ? 'off' : 'todo'} className="min-w-0 flex-1">
					<span id="cheap-model-now" className="block truncate" title={cheapNowText(now)}>
						{cheapNowText(now)}
					</span>
				</StateLine>
				{noKey && (
					<Button id="settings-cheap-model-go" type="button" variant="outline" size="sm" className="h-7 gap-1 px-2.5 text-(length:--retainnote-fs-caption)" onClick={onKey}>
						<KeyRound aria-hidden className="size-(--retainnote-icon-sm)" />
						{t('去填 key')}
					</Button>
				)}
				<Button id="cheap-model-test" type="button" variant="outline" size="sm" className="h-7 gap-1 px-2.5 text-(length:--retainnote-fs-caption)" disabled={!now.ready || testing} onClick={tryIt}>
					{testing ? <LoaderCircle aria-hidden className="size-(--retainnote-icon-sm) animate-spin motion-reduce:animate-none" /> : <FlaskConical aria-hidden className="size-(--retainnote-icon-sm)" />}
					{t('测试一下')}
				</Button>
			</div>
			{tried && (
				<StateLine tone={tried.tone} className="max-w-full">
					<span id="cheap-model-tried" className="block truncate" title={tried.text}>
						{tried.text}
					</span>
				</StateLine>
			)}
			<SettingsGroup>
				<SettingRow
					id="cheap-model-use-row"
					icon={Route}
					title={t('用哪个')}
					about={t('自动：有 DeepSeek 的 API key（给 Claude Code 或 pi 填的）就用它的快模型。也可以指定一个填了 key 的服务和模型，或者用 AI 面板里的一个 AI（比如用 DeepSeek 账号、OpenCode 的免费模型）：每次单独开一个只读的会话问一句，不给它任何工具，问完就关，不进对话列表。')}
				>
					<NativeSelect id="cheap-model-use" size="sm" aria-label={t('用哪个')} value={use} onChange={(event) => chooseUse(event.target.value as Use)}>
						<NativeSelectOption value="auto">{t('自动')}</NativeSelectOption>
						<NativeSelectOption value="service">{t('指定服务和模型')}</NativeSelectOption>
						<NativeSelectOption value="agent">{t('AI 面板里的 AI')}</NativeSelectOption>
					</NativeSelect>
				</SettingRow>
				{use === 'service' && !services.length && (
					<SettingRow icon={KeyRound} title={t('服务')} more={<span className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有填了 key 的服务')}</span>}>
						<Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2.5 text-(length:--retainnote-fs-caption)" onClick={onKey}>
							<KeyRound aria-hidden className="size-(--retainnote-icon-sm)" />
							{t('去填 key')}
						</Button>
					</SettingRow>
				)}
				{use === 'service' && services.length > 0 && (
					<>
						<SettingRow icon={KeyRound} title={t('服务')} about={t('在「设置 › AI」里填了 key 的服务（Claude Code、pi 的，和识别图片用的），Anthropic 接口、OpenAI 接口的都行。')}>
							<NativeSelect id="cheap-model-service" size="sm" className="max-w-56" aria-label={t('服务')} value={service?.id ?? ''} onChange={(event) => save({ use: 'service', service: event.target.value })}>
								{!service && <NativeSelectOption value="">{t('选一个')}</NativeSelectOption>}
								{services.map((entry) => (
									<NativeSelectOption key={entry.id} value={entry.id}>
										{entry.name}
									</NativeSelectOption>
								))}
							</NativeSelect>
						</SettingRow>
						<SettingRow icon={Box} title={t('模型')} about={t('选一个，或者自己填模型的名字；空着用它建议的第一个。')}>
							<Input
								id="cheap-model-model"
								list="cheap-model-suggested"
								className="h-7 w-48"
								aria-label={t('模型')}
								placeholder={service?.models[0] ?? t('模型的名字')}
								value={model}
								spellCheck={false}
								onChange={(event) => setModel(event.target.value)}
								onBlur={saveModel}
								onKeyDown={(event) => {
									if (event.key === 'Enter' && !event.nativeEvent.isComposing) saveModel();
								}}
							/>
							<datalist id="cheap-model-suggested">
								{(service?.models ?? []).map((name) => (
									<option key={name} value={name} />
								))}
							</datalist>
						</SettingRow>
					</>
				)}
				{use === 'agent' && (
					<>
						<SettingRow icon={Bot} title="AI" about={t('AI 面板里打开着的 AI。用它的账号或免费模型，不用另外填 key。')}>
							<NativeSelect
								id="cheap-model-agent"
								size="sm"
								aria-label="AI"
								value={agent}
								onChange={(event) => {
									save({ use: 'agent', agent: event.target.value });
									list(event.target.value);
								}}
							>
								{agents.map((entry) => (
									<NativeSelectOption key={entry.id} value={entry.id}>
										{entry.name}
									</NativeSelectOption>
								))}
							</NativeSelect>
						</SettingRow>
						<SettingRow icon={Box} title={t('模型')} about={t('它的哪个模型；「默认」是它自己选的那个。列出它的模型要先启动它，几秒钟。')}>
							<NativeSelect
								id="cheap-model-agent-model"
								size="sm"
								className="max-w-56"
								aria-label={t('模型')}
								value={choice.use === 'agent' ? choice.model : ''}
								onChange={(event) => {
									const picked = agentModels.find((entry) => entry.value === event.target.value);
									save({ use: 'agent', agent, model: event.target.value, modelName: picked?.name ?? '' });
								}}
							>
								<NativeSelectOption value="">{t('默认')}</NativeSelectOption>
								{agentModels.map((entry) => (
									<NativeSelectOption key={entry.value} value={entry.value}>
										{entry.name}
									</NativeSelectOption>
								))}
							</NativeSelect>
							<Button id="cheap-model-list" type="button" variant="ghost" size="sm" className="size-7 p-0" aria-label={t('列出它的模型')} title={t('列出它的模型')} disabled={!agent || listing} onClick={() => list(agent)}>
								{listing ? <LoaderCircle aria-hidden className="size-(--retainnote-icon-sm) animate-spin motion-reduce:animate-none" /> : <RefreshCw aria-hidden className="size-(--retainnote-icon-sm)" />}
							</Button>
						</SettingRow>
					</>
				)}
			</SettingsGroup>
			{use !== 'auto' && (
				<p id="cheap-model-privacy" className="flex items-start gap-1.5 text-(length:--retainnote-fs-caption) text-muted-foreground">
					<ShieldAlert aria-hidden className="mt-px size-(--retainnote-icon-sm) flex-none" />
					{use === 'agent' ? t('这些后台小活会把对话片段、笔记标题发给这个 AI。') : t('这些后台小活会把对话片段、笔记标题发给这个服务。')}
				</p>
			)}
			<Status id="cheap-model-status" {...status} />
		</div>
	);
}

/**
 * 设置 › AI › 通用 › 便宜的模型: what the RetainNote's own small jobs ask now, and the way to 自动帮你做, where it is chosen.
 */
export function CheapModelLine({ onGo }: { onGo(): void }) {
	const [now, setNow] = useState<CheapNow | null>(null);
	useEffect(() => {
		cheapShown().then((shown) => setNow(shown.now), () => {});
	}, []);
	return (
		<div className="flex min-w-0 items-center gap-2">
			{now && (
				<StateLine tone={now.ready ? 'ok' : 'todo'} className="min-w-0">
					<span id="ai-cheap-model-now" className="block max-w-48 truncate" title={cheapNowText(now)}>
						{cheapNowText(now)}
					</span>
				</StateLine>
			)}
			<Button id="ai-cheap-model-go" type="button" variant="ghost" size="sm" className="size-7 flex-none p-0" aria-label={t('去「自动帮你做」里选')} title={t('去「自动帮你做」里选')} onClick={onGo}>
				<ArrowRight aria-hidden className="size-(--retainnote-icon-sm)" />
			</Button>
		</div>
	);
}
