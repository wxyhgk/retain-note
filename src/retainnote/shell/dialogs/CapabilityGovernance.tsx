import { useEffect, useState } from 'react';
import { t } from '@blog/i18n/index.mjs';
import { Button } from '@retainnote/ui/button';
import { jsonOptions, request } from '../../api/http';
import { errorText, Status } from './Frame';

type Grants = { grants: { id: string; description: string; expiresAt: number | null }[] };
type Audit = { records: { kind: string; at: number; id?: string; version?: number; outcome?: string; requestId?: string }[] };

export function CapabilityGovernance() {
	const [grants, setGrants] = useState<Grants>();
	const [audit, setAudit] = useState<Audit>();
	const [token, setToken] = useState(window.retainNoteReviewToken);
	const [busy, setBusy] = useState(false);
	const [query, setQuery] = useState('');
	const [status, setStatus] = useState({ text: '', error: false });
	const [minutes, setMinutes] = useState(15);
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const ready = () => setToken(window.retainNoteReviewToken);
		window.addEventListener('retainnote-review-ready', ready);
		ready();
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => {
			window.removeEventListener('retainnote-review-ready', ready);
			window.clearInterval(timer);
		};
	}, []);

	async function refresh(id?: string, duration = 0) {
		setBusy(true);
		setStatus({ text: '', error: false });
		try {
			const base = '/api/retainnote';
			const options = id ? jsonOptions('POST', { id, minutes: duration }) : undefined;
			if (options) options.headers = { ...options.headers, 'x-retainnote-review': token ?? '' };
			setGrants(await request<Grants>(base + '/capability-grants', options));
			setAudit(await request<Audit>(base + '/capability-audit?' + new URLSearchParams({ requestId: query.trim() })));
		} catch (error) {
			setStatus({ text: errorText(error, t('无法读取授权或审计记录')), error: true });
		} finally {
			setBusy(false);
			setNow(Date.now());
		}
	}

	return (
		<details className="mt-4 border-t px-2 pt-3" onToggle={(event) => {
			if (event.currentTarget.open && !busy) void refresh();
		}}>
			<summary className="cursor-pointer text-[13px] font-medium">{t('能力授权与审计')}</summary>
			<div className="mt-2 grid gap-2 text-sm">
				{grants?.grants.map(({ id, description, expiresAt }) => {
					const active = expiresAt !== null && expiresAt > now;
					return (
						<div className="flex flex-wrap items-center gap-2" key={id}>
							<span title={description} className="break-all font-mono">{id}</span>
							{active && <time dateTime={new Date(expiresAt).toISOString()}>{new Date(expiresAt).toLocaleString()}</time>}
							<Button size="sm" variant="outline" disabled={busy || !token} onClick={() => void refresh(id, active ? 0 : minutes)}>
								{active ? t('撤销授权') : t('限时授权')}
							</Button>
						</div>
					);
				})}
				{grants?.grants.length === 0 && <span className="text-muted-foreground">{t('暂无支持限时授权的能力')}</span>}
				{Boolean(grants?.grants.length) && <label>{t('授权分钟数')} <select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>{[5, 15, 60].map((value) => <option key={value}>{value}</option>)}</select></label>}
				<form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void refresh(); }}>
					<input className="rounded border bg-background px-2 py-1" aria-label={t('请求 ID')} placeholder={t('请求 ID')} value={query} onChange={(event) => setQuery(event.target.value)} />
					<Button size="sm" variant="outline" disabled={busy}>{t('查询')}</Button>
				</form>
				{audit && <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs">{audit.records.map(({ at, id, version, kind, outcome, requestId }) => [
					new Date(at).toLocaleString(), id, version && t('版本 {version}', { version }), kind, outcome, requestId,
				].filter(Boolean).join(' · ')).join('\n') || t('没有匹配的审计记录')}</pre>}
				<Status id="capability-governance-status" {...status} />
			</div>
		</details>
	);
}
