import { useEffect, useState, type FormEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { rebuildSemantic, saveSemanticSettings, semanticSettings, semanticStatus, type SemanticSettingsShown, type SemanticStatus } from '../../api/semantic';
import { watchSemanticIndex } from '../../common/disk-events';
import { Field } from './AiSettings';
import { Actions, errorText, Status } from './Frame';

/** How the index is, in a line: nothing set, building, how much is in it, what went wrong last. */
function statusLine(status: SemanticStatus | null): { text: string; error: boolean } {
	if (!status) return { text: '', error: false };
	if (!status.available) return { text: status.error ?? t('打不开索引'), error: true };
	if (!status.configured) return { text: t('还没有设置：填好接口地址和模型，保存后就开始建立索引。'), error: false };
	if (status.state === 'indexing') return { text: t('正在建立索引：{done}/{total}', { done: status.done, total: status.total }), error: false };
	if (status.error) return { text: t('上次建立索引时出错：{error}', { error: status.error }), error: true };
	const counted = t('已索引 {sources} 个页面、文件和对话，共 {chunks} 段。', { sources: status.sources, chunks: status.chunks });
	return { text: status.failed ? `${counted} ${t('{failed} 个没能索引：{first}', { failed: status.failed, first: status.firstError ?? '' })}` : counted, error: false };
}

/**
 * 设置 › AI › 按意思搜: the vector model the notes are indexed with (an OpenAI-compatible `/embeddings`: a local Ollama's
 * bge-m3, SiliconFlow…), its key written and never read back; how the index is now, followed as it is built; the index
 * made again.
 */
export function SemanticSettings() {
	const [shown, setShown] = useState<SemanticSettingsShown | null>(null);
	const [status, setStatus] = useState<SemanticStatus | null>(null);
	const [said, setSaid] = useState({ text: '', error: false });
	useEffect(() => {
		semanticSettings().then(setShown, (error: unknown) => setSaid({ text: errorText(error, t('读不到按意思搜的设置')), error: true }));
		const look = () => void semanticStatus().then(setStatus, () => {});
		look();
		return watchSemanticIndex(look);
	}, []);
	return shown ? <SemanticForm shown={shown} status={status} onStatus={setStatus} /> : <Status id="semantic-settings-status" {...said} />;
}

function SemanticForm({ shown, status, onStatus }: { shown: SemanticSettingsShown; status: SemanticStatus | null; onStatus(status: SemanticStatus): void }) {
	const [baseUrl, setBaseUrl] = useState(shown.baseUrl);
	const [model, setModel] = useState(shown.model);
	const [key, setKey] = useState('');
	const [keySaved, setKeySaved] = useState(shown.keySaved);
	const [said, setSaid] = useState({ text: '', error: false });
	const [saving, setSaving] = useState(false);

	async function save(event: FormEvent): Promise<void> {
		event.preventDefault();
		setSaving(true);
		setSaid({ text: t('正在保存…'), error: false });
		try {
			// Empty: the saved key stays; a space: it goes.
			const settings = await saveSemanticSettings({ baseUrl, model, ...(key ? { apiKey: key.trim() } : {}) });
			setKey('');
			setKeySaved(settings.keySaved);
			setSaid({ text: settings.configured ? t('已保存，正在后台建立索引') : t('已保存'), error: false });
			onStatus(await semanticStatus());
		} catch (error) {
			setSaid({ text: errorText(error, t('没能保存')), error: true });
		} finally {
			setSaving(false);
		}
	}

	async function rebuild(): Promise<void> {
		if (!window.confirm(t('丢掉现有的索引，从头再建一遍？每一段都要重新请求向量模型。'))) return;
		try {
			onStatus(await rebuildSemantic());
			setSaid({ text: t('正在从头建立索引'), error: false });
		} catch (error) {
			setSaid({ text: errorText(error, t('没能重建索引')), error: true });
		}
	}

	const line = statusLine(status);
	return (
		<form className="grid gap-4" onSubmit={(event) => void save(event)}>
			<Field label={t('接口地址')}>
				<Input id="semantic-base-url" autoComplete="off" spellCheck={false} value={baseUrl} placeholder={t('例如 http://localhost:11434/v1（Ollama）或 https://api.siliconflow.cn/v1')} onChange={(event) => setBaseUrl(event.target.value)} />
			</Field>
			<Field label={t('模型')}>
				<Input id="semantic-model" autoComplete="off" spellCheck={false} value={model} placeholder={t('例如 bge-m3、BAAI/bge-m3')} onChange={(event) => setModel(event.target.value)} />
			</Field>
			<Field label="Key">
				<Input id="semantic-key" type="password" autoComplete="off" value={key} placeholder={keySaved ? t('已保存（不改就空着）') : t('本机的 Ollama 不用填')} onChange={(event) => setKey(event.target.value)} />
			</Field>
			{keySaved && <small className="-mt-2 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{t('要换 key 就填新的；要删掉保存的 key，填一个空格再保存。')}</small>}
			<small className="-mt-1 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{t('换了接口地址或模型，旧的索引会丢掉，全部重新建立。公式照原样交给模型；分子结构、计算输入输出这类数据块只交给它一行说明。')}</small>
			<Status id="semantic-settings-status" {...said} />
			<Actions>
				<Button id="semantic-rebuild" type="button" variant="outline" size="sm" disabled={!status?.configured || status.state === 'indexing'} onClick={() => void rebuild()}>
					{t('重建索引')}
				</Button>
				<Button id="semantic-settings-save" type="submit" size="sm" disabled={saving}>
					{t('保存')}
				</Button>
			</Actions>
			<p id="semantic-index-status" className={line.error ? 'is-error text-(length:--retainnote-fs-caption) leading-normal text-destructive' : 'text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground'} role="status" aria-live="polite">
				{line.text}
			</p>
		</form>
	);
}
