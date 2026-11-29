import { jsonOptions, request } from './http.ts';

declare global {
	interface Window {
		retainNoteReviewToken?: string | null;
	}
}

type RuleExtension = { id: string; version: number; title: string };
type Proposal = {
	digest: string;
	pack: RuleExtension & {
		columns: { name: string; checks: string[] }[];
		examples: { csv: string; expect: string[] }[];
	};
	examples: { actual: string[] }[];
};

export type RuleExtensions = {
	pending: Proposal[];
	active: (RuleExtension & { digest: string })[];
};

const base = '/api/retainnote/rule-extensions';

export function listRuleExtensions() {
	return request<RuleExtensions>(base);
}

export function changeRuleExtension(action: 'approve' | 'disable', id: string, digest: string, token: string) {
	const options = jsonOptions('POST', { id, digest });
	const headers = new Headers(options.headers);
	headers.set('x-retainnote-review', token);
	return request<RuleExtensions>(base + '/' + action, { ...options, headers });
}
