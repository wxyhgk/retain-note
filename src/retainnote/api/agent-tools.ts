import { desktopBridge } from '../common/desktop-bridge';
import { jsonOptions, request } from './http';

export type Skill = { name: string; description: string; body: string; enabled: boolean };
export type SkillLibrary = { revision: number; items: Skill[]; active: boolean };
export type Connection = { id: string; name: string; supported: boolean; enabled: boolean };
export type AgentTools = { skills: SkillLibrary; agents: Connection[] };
export type Control = { kind: 'action' | 'state' | 'directory'; path: string; description?: string };
export type SkillChange = { action: 'create' | 'update'; item: Skill } | { action: 'remove'; name: string };

function change<T>(route: string, data: unknown) {
	const options = jsonOptions('POST', data);
	const headers = new Headers(options.headers);
	const review = desktopBridge()?.reviewToken;
	if (review) headers.set('x-retainnote-review', review);
	return request<T>('/api/retainnote/agent-tools/' + route, { ...options, headers });
}

export const agentTools = () => request<AgentTools>('/api/retainnote/agent-tools');
export const saveSkill = (revision: number, action: SkillChange) => change<SkillLibrary>('skills', {
	revision, name: action.action === 'remove' ? action.name : action.item.name, ...action,
});
export const connectMcp = (id: string, enabled: boolean) => change<Connection[]>('mcp', { id, enabled });
export const listControls = (path: string) => request<Control[]>('/api/retainnote/control-tree/list', jsonOptions('POST', { path }));
