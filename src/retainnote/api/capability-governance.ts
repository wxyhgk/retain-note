import { jsonOptions, request } from './http';

export type CapabilityGrants = { grants: { id: string; description: string; expiresAt: number | null }[] };
export type CapabilityAudit = { records: { kind: string; at: number; id?: string; version?: number; outcome?: string; requestId?: string }[] };

export function listCapabilityGrants(): Promise<CapabilityGrants> {
	return request('/api/retainnote/capability-grants');
}

export function reviewCapabilityGrant(id: string, minutes: number, token: string): Promise<CapabilityGrants> {
	const options = jsonOptions('POST', { id, minutes });
	const headers = new Headers(options.headers);
	headers.set('x-retainnote-review', token);
	return request('/api/retainnote/capability-grants', { ...options, headers });
}

export function listCapabilityAudit(requestId: string): Promise<CapabilityAudit> {
	return request('/api/retainnote/capability-audit?' + new URLSearchParams({ requestId }));
}
