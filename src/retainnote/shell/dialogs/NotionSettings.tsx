import { useEffect, useState, type FormEvent } from 'react';

import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { Input } from '@retainnote/ui/input';
import { checkNotion, notionShown, saveNotionToken, type NotionShown } from '../../api/client';
import { Field } from './AiSettings';
import { Actions, errorText, Status } from './Frame';

/** Whom the key lets in, said. */
const whom = (shown: NotionShown) => t('已连上 Notion：{workspace}（集成「{name}」）', { workspace: shown.workspace || t('工作区'), name: shown.name || 'Notion' });

/**
 * 设置 › 连接 › Notion: the key of an internal integration of the author's (notion.so › 集成), kept on this machine; how to
 * make one and share pages with it; whether it works. The key is written, never read back.
 */
export function NotionSettings() {
	const [saved, setSaved] = useState<boolean | null>(null);
	const [key, setKey] = useState('');
	const [status, setStatus] = useState({ text: '', error: false });
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		notionShown().then(
			(shown) => {
				setSaved(shown.tokenSaved);
				if (!shown.tokenSaved) return;
				setStatus({ text: t('正在连 Notion…'), error: false });
				checkNotion().then((checked) => setStatus({ text: whom(checked), error: false }), (error: unknown) => setStatus({ text: errorText(error, t('连不上 Notion')), error: true }));
			},
			(error: unknown) => setStatus({ text: errorText(error, t('读不到 Notion 设置')), error: true }),
		);
	}, []);

	async function save(event: FormEvent): Promise<void> {
		event.preventDefault();
		if (!key) return;
		setBusy(true);
		setStatus({ text: t('正在保存，连 Notion 试一下…'), error: false });
		try {
			const shown = await saveNotionToken(key);
			setKey('');
			setSaved(shown.tokenSaved);
			setStatus({ text: shown.tokenSaved ? whom(shown) : t('已删掉保存的密钥'), error: false });
		} catch (error) {
			// Kept all the same: told why it does not work.
			setSaved(key.trim() !== '');
			setKey('');
			setStatus({ text: errorText(error, t('没能保存')), error: true });
		} finally {
			setBusy(false);
		}
	}

	return (
		<form className="grid gap-4" onSubmit={(event) => void save(event)}>
			<ol className="grid list-decimal gap-1.5 pl-5 text-(length:--retainnote-fs-ui) leading-relaxed text-muted-foreground">
				<li>{t('在 Notion 的「设置 › 连接 › 开发或管理集成」（notion.so/profile/integrations）新建一个「内部」集成，复制它的密钥（ntn_ 开头）。')}</li>
				<li>{t('填到下面，保存。')}</li>
				<li>{t('在 Notion 里打开要给 RetainNote 用的页面，右上角 ⋯ ›「连接」› 选这个集成。它下面的子页面、数据库也一起能用。')}</li>
			</ol>
			<Field label={t('集成的密钥')}>
				<Input id="notion-token" type="password" autoComplete="off" spellCheck={false} value={key} placeholder={saved ? t('已保存（不改就空着）') : 'ntn_…'} onChange={(event) => setKey(event.target.value)} />
			</Field>
			{saved && <small className="-mt-2 text-(length:--retainnote-fs-caption) leading-normal text-muted-foreground">{t('要换就填新的；要删掉，填一个空格再保存。')}</small>}
			<Status id="notion-settings-status" {...status} />
			<Actions>
				<Button id="notion-settings-save" type="submit" size="sm" disabled={busy || !key}>
					{t('保存')}
				</Button>
			</Actions>
		</form>
	);
}
