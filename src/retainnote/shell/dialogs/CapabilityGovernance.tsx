import { useEffect, useState } from 'react';
import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { desktopBridge } from '../../common/desktop-bridge';
import { listCapabilityAudit, listCapabilityGrants, reviewCapabilityGrant } from '../../api/capability-governance';
import { errorText, Status } from './Frame';

export function CapabilityGovernance({ revision = 0 }: { revision?: number }) {
	const [grants, setGrants] = useState<Awaited<ReturnType<typeof listCapabilityGrants>>>();
	const [audit, setAudit] = useState<Awaited<ReturnType<typeof listCapabilityAudit>>>();
	const [token, setToken] = useState(() => desktopBridge()?.reviewToken ?? null);
	const [busy, setBusy] = useState(false);
	const [query, setQuery] = useState('');
	const [status, setStatus] = useState({ text: '', error: false });
	const [minutes, setMinutes] = useState(15);
	const [now, setNow] = useState(Date.now);
	const [expanded, setExpanded] = useState(false);
	useEffect(() => {
		const ready = () => setToken(desktopBridge()?.reviewToken ?? null);
		window.addEventListener('retainnote-review-ready', ready);
		ready();
		return () => {
			window.removeEventListener('retainnote-review-ready', ready);
		};
	}, []);
	useEffect(() => {
		if (!expanded || !grants?.grants.some(({ expiresAt }) => expiresAt !== null && expiresAt > Date.now())) return;
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [expanded, grants, now]);
	useEffect(() => {
		if (expanded) void refresh();
	}, [revision]);

	async function refresh(id?: string, duration = 0) {
		setBusy(true);
		setStatus({ text: '', error: false });
		try {
			if (id) {
				if (!token) throw new Error(t('请在 RetainNote.app 主窗口操作'));
				setGrants(await reviewCapabilityGrant(id, duration, token));
			} else setGrants(await listCapabilityGrants());
			setAudit(await listCapabilityAudit(query.trim()));
		} catch (error) {
			setStatus({ text: errorText(error, t('无法读取授权或审计记录')), error: true });
		} finally {
			setBusy(false);
			setNow(Date.now());
		}
	}

	return (
		<details className="mt-4 border-t px-2 pt-3" onToggle={(event) => {
			const open = event.currentTarget.open;
			setExpanded(open);
			if (open) void refresh();
		}}>
			<summary className="cursor-pointer text-(length:--retainnote-fs-ui) font-medium">{t('能力授权与审计')}</summary>
			<div className="mt-2 grid gap-2 text-(length:--retainnote-fs-body)">
				<div className="flex flex-wrap items-center gap-2">
					<Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh()}>{t('刷新')}</Button>
				</div>
				{!token && <p className="text-(length:--retainnote-fs-caption) text-muted-foreground">{t('授权和撤销需要在 RetainNote.app 主窗口操作。这里仍可查看授权与审计记录。')}</p>}
				{grants?.grants.map(({ id, description, expiresAt }) => {
					const active = expiresAt !== null && expiresAt > now;
					return (
						<div className="flex flex-wrap items-center gap-2" key={id}>
							<span title={description} className="break-all font-mono">{id}</span>
							{active && <time dateTime={new Date(expiresAt).toISOString()}>{t('剩余 {seconds} 秒', { seconds: Math.max(0, Math.ceil((expiresAt - now) / 1000)) })}</time>}
							{!active && <label className="flex items-center gap-1">{t('授权有效期')} <select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>{[5, 15, 60].map((value) => <option key={value} value={value}>{t('{minutes} 分钟', { minutes: value })}</option>)}</select></label>}
							<Button size="sm" variant="outline" disabled={busy || !token} title={!token ? t('请在 RetainNote.app 主窗口操作') : undefined} onClick={() => void refresh(id, active ? 0 : minutes)}>
								{active ? t('撤销授权') : t('限时授权')}
							</Button>
						</div>
					);
				})}
				{grants?.grants.length === 0 && <span className="text-muted-foreground">{t('暂无支持限时授权的能力')}</span>}
				<form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void refresh(); }}>
					<input className="rounded-xs border bg-background px-2 py-1" aria-label={t('请求 ID')} placeholder={t('请求 ID')} value={query} onChange={(event) => setQuery(event.target.value)} />
					<Button size="sm" variant="outline" disabled={busy}>{t('查询')}</Button>
				</form>
				{audit && <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-(length:--retainnote-fs-caption)">{audit.records.map(({ at, id, version, kind, outcome, requestId }) => [
					new Date(at).toLocaleString(), id, version && t('版本 {version}', { version }), kind, outcome, requestId,
				].filter(Boolean).join(' · ')).join('\n') || t('没有匹配的审计记录')}</pre>}
				<Status id="capability-governance-status" {...status} />
			</div>
		</details>
	);
}
