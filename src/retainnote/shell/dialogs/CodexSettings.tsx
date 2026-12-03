import { useState } from 'react';
import { Server } from 'lucide-react';

import { t } from '@blog/i18n/index.mjs';
import { cn } from '@retainnote/lib/utils';
import { checkCodexService, deleteCodexService, saveCodexService, chooseCodexService, type CodexService, type CodexServicesShown } from '../../api/client';
import { AgentPanelCard } from './agent-panel-layout';
import { Field, KeyLink, Result, failure, quiet } from './models-parts';
import type { ModelsHost } from './ModelsSettings';

/** What is typed of a service: a new one (`id` empty) or one saved. */
type Draft = { id: string; preset: string; name: string; baseUrl: string; apiKey: string; model: string };

/** What a check found, in a line: the model that answered, what it said, how many models the service lists. */
function checkedSaid(checked: { model: string; answered: string; models: string[] }): string {
	const listed = checked.models.length ? t('；它列出了 {count} 个模型：{some}', { count: checked.models.length, some: checked.models.slice(0, 6).join('、') + (checked.models.length > 6 ? '…' : '') }) : t('；它没有列出模型，用填的那个');
	return t('能用：{model} 回答了「{answer}」', { model: checked.model, answer: checked.answered.slice(0, 40) }) + listed;
}

/**
 * Codex's services (server/ai/codex-services.mjs): besides its own setting (its ChatGPT login, or ~/.codex), as many as
 * the author adds — OpenAI with an API key, OpenRouter, any address that speaks OpenAI's Responses API — each with its key
 * (kept on this machine, never shown again) and a model to begin with. 「检查」 tries one as Codex talks to it and lists
 * its models; 「保存」 tries it too and saves it only if Codex can use it. Which one a conversation runs on is chosen in the
 * AI panel's model menu; a new one begins on the one used last (「新对话用它」 here too).
 */
export function CodexServicesSettings({ shown, onShown, readFailed, host }: { shown: CodexServicesShown | null; onShown(next: CodexServicesShown): void; readFailed: string; host: ModelsHost | null }) {
	const [draft, setDraft] = useState<Draft | null>(null);
	const [said, say] = useState(quiet);
	const [busy, setBusy] = useState(false);
	const presets = shown?.presets ?? [];
	const preset = presets.find((entry) => entry.id === draft?.preset) ?? presets.at(-1);
	const editing = draft?.id ? shown?.services.find((entry) => entry.id === draft.id) : undefined;

	function begin(service?: CodexService): void {
		const first = presets[0];
		setDraft(service ? { id: service.id, preset: service.preset, name: service.name, baseUrl: service.baseUrl, apiKey: '', model: service.model } : { id: '', preset: first?.id ?? 'custom', name: '', baseUrl: '', apiKey: '', model: '' });
		say(quiet);
	}

	/** What is sent of the draft: a key left empty keeps the one saved; an address left empty, the preset's. */
	const change = (from: Draft) => ({ ...(from.id ? { id: from.id } : {}), preset: from.preset, name: from.name, baseUrl: from.baseUrl, model: from.model, ...(from.apiKey.trim() ? { apiKey: from.apiKey.trim() } : {}) });

	async function tryIt(): Promise<void> {
		if (!draft) return;
		setBusy(true);
		say({ text: t('正在问它一句（Responses 接口）…'), tone: '' });
		try {
			say({ text: checkedSaid(await checkCodexService(change(draft))), tone: 'ok' });
		} catch (error) {
			say(failure(error, t('Codex 用不了它')));
		} finally {
			setBusy(false);
		}
	}

	async function keep(): Promise<void> {
		if (!draft) return;
		setBusy(true);
		say({ text: t('先试一下 Codex 能不能用它…'), tone: '' });
		try {
			const saved = await saveCodexService(change(draft));
			onShown(saved);
			setDraft(null);
			const name = saved.services.find((entry) => entry.id === saved.saved)?.name ?? '';
			say({ text: `${checkedSaid(saved.checked)}${t('。已保存；新开的 Codex 对话用它，在模型菜单里能换。')}`, tone: 'ok' });
			host?.saved('codex', name);
		} catch (error) {
			say(failure(error, t('没能保存')));
		} finally {
			setBusy(false);
		}
	}

	async function act(run: () => Promise<CodexServicesShown>, done: string): Promise<void> {
		try {
			onShown(await run());
			say({ text: done, tone: 'ok' });
		} catch (error) {
			say(failure(error, t('没能保存')));
		}
	}

	const field = (key: keyof Draft) => ({ value: draft?.[key] ?? '', onChange: (event: { target: { value: string } }) => draft && setDraft({ ...draft, [key]: event.target.value }), spellCheck: false, disabled: busy });
	const rows = shown ? [{ id: shown.own.id, name: shown.own.name, about: t('ChatGPT 账号，或者 ~/.codex 里设的'), service: undefined as CodexService | undefined }, ...shown.services.map((service) => ({ id: service.id, name: service.name, about: `${service.baseUrl}${service.model ? ` · ${service.model}` : ''}`, service }))] : [];

	return (
		<AgentPanelCard
			data-testid="codex-services"
			data-settings-card="codex-services"
			icon={Server}
			title={t('用哪家服务')}
			description={t('Codex 只会说 OpenAI 的 Responses 接口：能接 OpenAI 的 API key、OpenRouter，或别的支持这个接口的地址。可以加好几家；每个对话用哪家，在 AI 面板的模型菜单里选，新对话用上次用的那家。key 只存在这台电脑上。')}
		>
			<div className="ai-sheet is-in-settings">
				<ul className="grid gap-1" aria-label={t('Codex 的服务')}>
					{rows.map((row) => {
						const last = shown?.last === row.id;
						return (
							<li key={row.id} data-codex-service={row.id} className={cn('flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-border px-2.5 py-1.5', last && 'border-foreground')}>
								<span className="grid min-w-0 flex-1 gap-0.5">
									<strong className="truncate text-(length:--retainnote-fs-ui) font-medium text-foreground">{row.name}</strong>
									<span className="truncate text-(length:--retainnote-fs-caption) text-muted-foreground" title={row.about}>
										{row.about}
									</span>
								</span>
								{last ? (
									<span className="ai-sheet-badge">{t('新对话用它')}</span>
								) : (
									<button type="button" onClick={() => void act(() => chooseCodexService(row.id), t('新开的 Codex 对话用「{name}」', { name: row.name }))}>
										{t('新对话用它')}
									</button>
								)}
								{row.service && (
									<>
										<button type="button" aria-label={t('改 {name}', { name: row.name })} onClick={() => begin(row.service)}>
											{t('改')}
										</button>
										<button
											type="button"
											aria-label={t('删掉 {name}', { name: row.name })}
											onClick={() => {
												if (!window.confirm(t('删掉 Codex 的服务「{name}」和它的 key？用它的对话要在模型菜单里换一家才能接着说。', { name: row.name }))) return;
												if (draft?.id === row.id) setDraft(null);
												void act(() => deleteCodexService(row.id), t('已删掉「{name}」', { name: row.name }));
											}}
										>
											{t('删掉')}
										</button>
									</>
								)}
							</li>
						);
					})}
				</ul>
				{!draft && (
					<div className="ai-sheet-actions">
						<button type="button" disabled={!shown} onClick={() => begin()}>
							{t('加一个服务')}
						</button>
					</div>
				)}
				{draft && (
					<div className="mt-2 border-t border-border pt-1" data-testid="codex-service-form">
						<Field label={t('哪一种')}>
							<select
								className="ai-sheet-provider"
								aria-label={t('哪一种服务')}
								value={draft.preset}
								disabled={busy || Boolean(draft.id)}
								onChange={(event) => {
									setDraft({ ...draft, preset: event.target.value, baseUrl: '', model: '' });
									say(quiet);
								}}
							>
								{presets.map((entry) => (
									<option key={entry.id} value={entry.id}>
										{entry.name}
									</option>
								))}
							</select>
						</Field>
						<Field label={t('名字')}>
							<input placeholder={preset?.baseUrl ? preset.name : t('比如：公司的网关')} {...field('name')} />
						</Field>
						<Field label={t('接口地址')}>
							<input type="url" placeholder={preset?.baseUrl || 'https://…/v1'} {...field('baseUrl')} />
						</Field>
						<Field label="API key" hint={<KeyLink url={preset?.keyUrl} />}>
							<input type="password" autoComplete="off" placeholder={editing?.hasKey ? t('已保存（不改就留空）') : t('粘贴 API key')} {...field('apiKey')} />
						</Field>
						<Field label={t('默认模型')}>
							<input placeholder={preset?.model || t('留空：用它列出的第一个')} {...field('model')} />
						</Field>
						<div className="ai-sheet-actions">
							<button type="button" disabled={busy} onClick={() => setDraft(null)}>
								{t('取消')}
							</button>
							<button type="button" disabled={busy} title={t('列出它的模型，用一句话试它的 Responses 接口；不保存。')} onClick={() => void tryIt()}>
								{t('检查')}
							</button>
							<button type="button" className="is-primary" disabled={busy} onClick={() => void keep()}>
								{t('保存')}
							</button>
						</div>
					</div>
				)}
				<Result said={said.text ? said : readFailed ? { text: readFailed, tone: 'error' } : quiet} />
			</div>
		</AgentPanelCard>
	);
}
