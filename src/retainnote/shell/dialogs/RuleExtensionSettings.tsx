import { useEffect, useState } from 'react';
import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { desktopBridge } from '../../common/desktop-bridge';
import { changeRuleExtension, listRuleExtensions, type RuleExtensions } from '../../api/rule-extensions';
import { errorText, Status } from './Frame';
import { askConfirm } from './Confirm';

function ExampleResult({ index, expected, actual }: { index: number; expected: string[]; actual?: string[] }) {
	const want = [...expected].sort();
	const got = [...(actual ?? [])].sort();
	const passed = actual !== undefined && JSON.stringify(got) === JSON.stringify(want);
	return (
		<span className={passed ? 'text-muted-foreground' : 'text-destructive'}>
			{t('样例 {index}', { index: index + 1 })} · {passed ? t('符合预期') : t('与预期不符')} · {t('预期 {expected}，实际 {actual}', {
				expected: want.join(', ') || t('通过'),
				actual: actual === undefined ? t('无结果') : got.join(', ') || t('通过'),
			})}
		</span>
	);
}

export function RuleExtensionSettings({ revision = 0 }: { revision?: number }) {
	const [listed, setListed] = useState<RuleExtensions>();
	const [token, setToken] = useState(() => desktopBridge()?.reviewToken ?? null);
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState({ text: '', error: false });

	useEffect(() => {
		function ready() { setToken(desktopBridge()?.reviewToken ?? null); }
		window.addEventListener('retainnote-review-ready', ready);
		ready();
		return () => window.removeEventListener('retainnote-review-ready', ready);
	}, []);

	useEffect(() => {
		let current = true;
		listRuleExtensions().then(
			(next) => { if (current) setListed(next); },
			(error: unknown) => { if (current) setStatus({ text: errorText(error, t('读不到规则扩展')), error: true }); },
		);
		return () => { current = false; };
	}, [token, revision]);

	async function run(action: 'refresh' | 'approve' | 'disable', id = '', digest = '') {
		if (action !== 'refresh' && !token) return;
		setBusy(true);
		setStatus({ text: '', error: false });
		try {
			if (action === 'disable' && !(await askConfirm(t('停用这条规则？\n依赖它的 CSV 预检会立即不可用。'), t('停用')))) return;
			setListed(await (action === 'refresh' ? listRuleExtensions() : changeRuleExtension(action, id, digest, token!)));
			if (action === 'approve') setStatus({ text: t('规则已启用，可以回到原对话使用'), error: false });
		} catch (error) {
			setStatus({ text: errorText(error, t('没能更新规则扩展')), error: true });
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className="grid gap-2 px-2" aria-label={t('CSV 规则扩展')} data-settings-card="rule-extensions">
			<div className="flex items-center justify-between">
				<h3 className="text-(length:--retainnote-fs-ui) font-medium">{t('CSV 规则扩展')}</h3>
				<Button variant="ghost" size="sm" disabled={busy} onClick={() => void run('refresh')}>{t('刷新')}</Button>
			</div>
			{!token && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('请在 RetainNote.app 主窗口审阅和启用规则。')}</p>}
			{listed && !listed.pending.length && !listed.active.length &&
				<p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('还没有规则。可以在 AI 对话中提交一套 CSV 预检规则。')}</p>}
			{listed?.pending.map(({ pack, digest, examples }) => (
				<details key={digest} className="rounded-md border px-3 py-2 text-(length:--retainnote-fs-body)">
					<summary className="cursor-pointer break-words">
						{pack.title} · {t('版本 {version}', { version: pack.version })} · {t('待批准')}
					</summary>
					<p className="my-2 break-all font-mono text-(length:--retainnote-fs-caption)">{pack.id} · SHA-256 {digest}</p>
					<ul className="mb-2 text-(length:--retainnote-fs-caption)">
						{pack.columns.map(({ name, checks }) => (
							<li key={name} className="break-all">{name} · {checks.join(', ') || t('必需列')}</li>
						))}
					</ul>
					{pack.examples.map(({ csv }, index) => (
						<div key={index} className="my-2 text-(length:--retainnote-fs-caption)">
							<ExampleResult index={index} expected={pack.examples[index]!.expect} actual={examples[index]?.actual} />
							<pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-sm bg-(--retainnote-card) p-2">{csv}</pre>
						</div>
					))}
					<Button size="sm" disabled={busy || !token} title={!token ? t('请在 RetainNote.app 主窗口操作') : undefined} onClick={() => void run('approve', pack.id, digest)}>{t('批准并启用')}</Button>
				</details>
			))}
			{listed?.active.map(({ id, version, title, digest }) => (
				<div key={id} className="flex items-center justify-between gap-2 text-(length:--retainnote-fs-body)">
					<span className="min-w-0 break-words">{title} · {t('版本 {version}', { version })}</span>
					<Button variant="outline" size="sm" disabled={busy || !token} title={!token ? t('请在 RetainNote.app 主窗口操作') : undefined} onClick={() => void run('disable', id, digest)}>{t('停用')}</Button>
				</div>
			))}
			<Status id="rule-extension-status" {...status} />
		</section>
	);
}
