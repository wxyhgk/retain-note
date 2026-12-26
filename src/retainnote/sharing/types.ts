import { t } from '@blog/i18n/index.mjs';

export const roles = { view: t('可查看'), comment: t('可评论'), edit: t('可编辑'), owner: t('所有者') };
export type Role = keyof typeof roles;
export type Range = { from: number; to: number };
export type Member = { id: string; name: string; role: Role; active?: boolean; range?: Range };
export type Invitation = {
	publicUrl?: string; publicMode?: 'direct' | 'proxy'; managed?: boolean;
	images?: boolean;
	id: string; label: string; role: Role; expires: number; token: string; request?: { name: string; at: number };
};
type Author = { name: string; author: string };
export type Post = Author & { text: string; at: number; id: string; reactions: Author[] };
export type Thread = {
	id: string; range?: Range & { detached?: boolean; quote: string }; posts: Post[]; resolved: boolean; suggestion?: string; accepted?: boolean;
};
export type PageInfo = {
	appearance?: { wide: boolean; numbered: boolean; icon?: string };
	/** Private frontmatter is sent exclusively to the owner connection. */
	prefix?: string; revision?: string; properties?: import('../types').ArticleProperties;
	publicShare?: {
		mode: 'off' | 'direct' | 'proxy'; url: string; port: number; activeUrl?: string;
		fingerprint?: string; error?: string; customCert: boolean; managed: boolean;
	};
	title: string; threads: Thread[]; log: { name: string; action: string; detail: string; at: number }[];
	people: Member[]; role: Role; links: Invitation[]; urls: string[]; fingerprint: string;
	snapshots: { id: string; at: number; name: string }[];
};
export type Connection = PageInfo & {
	id: string; author: string; name: string; online: boolean; dirty: boolean; ended: boolean;
	writeback?: 'pending' | 'saved' | 'failed' | 'conflict'; writebackError?: string;
	error: string; preview?: { id: string; body: string; version: number }; following?: string;
};
export const writable = (role: Role) => role === 'owner' || role === 'edit';
export const color = (id: string) => `var(--retainnote-member-${(id.charCodeAt(0) || 0) % 6})`;
export type WireChange = { clientID: string; changes: unknown };
export type Incoming =
	| { type: 'image'; id: string; url: string }
	| { type: 'join'; id: string; author: string; name: string; role: Role; epoch: string; version: number; y: string; body?: string; updates?: WireChange[] }
	| { type: 'updates'; version: number; y?: string; count?: number; by?: string; op?: string; updates: WireChange[] }
	| { type: 'presence'; people: Member[] }
	| { type: 'role'; role: Role }
	| { type: 'name'; name: string }
	| { type: 'preview'; id: string; body: string; version: number }
	| { type: 'error'; action: string; error: string }
	| { type: 'ok'; action: string }
	| { type: 'end'; error: string }
	| ({ type: 'room' } & PageInfo);
