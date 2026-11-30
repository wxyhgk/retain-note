import { randomBytes } from 'node:crypto';

export type CdpEventListener = (event: unknown, method: string, params: Record<string, unknown>) => void;

export interface CdpDebugger {
	isAttached(): boolean;
	attach(protocolVersion?: string): void;
	detach(): void;
	sendCommand(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
	on(event: 'message', listener: CdpEventListener): this;
	removeListener(event: 'message', listener: CdpEventListener): this;
}

export interface CdpWebContents {
	readonly debugger: CdpDebugger;
}

type AxValue = { value?: unknown };
type AxProperty = { name?: string; value?: AxValue };
type AxNode = {
	nodeId: string;
	ignored?: boolean;
	role?: AxValue;
	name?: AxValue;
	parentId?: string;
	backendDOMNodeId?: number;
	properties?: AxProperty[];
};

type RefEntry = { nodeId: string; backendNodeId: number; role: string; name: string };

const ACTIONABLE_ROLES = new Set([
	'button', 'checkbox', 'combobox', 'link', 'listbox', 'menuitem', 'option',
	'radio', 'searchbox', 'slider', 'spinbutton', 'switch', 'tab', 'textbox',
]);
const CONTEXT_ROLES = new Set([
	'main', 'navigation', 'region', 'article', 'paragraph', 'list', 'listitem',
	'table', 'row', 'cell', 'columnheader', 'StaticText',
]);
const MAX_TYPE_LENGTH = 4000;
export const CDP_COMMAND_TIMEOUT_MS = 8000;

function valueOf(value: AxValue | undefined): string {
	return typeof value?.value === 'string' ? value.value.trim() : '';
}

function centerOf(model: Record<string, unknown>): { x: number; y: number } {
	const content = model.content;
	if (!Array.isArray(content) || content.length < 8 || content.some((part) => typeof part !== 'number' || !Number.isFinite(part))) {
		throw new Error('Element has no visible box');
	}
	const xs = [content[0], content[2], content[4], content[6]] as number[];
	const ys = [content[1], content[3], content[5], content[7]] as number[];
	return {
		x: (Math.min(...xs) + Math.max(...xs)) / 2,
		y: (Math.min(...ys) + Math.max(...ys)) / 2,
	};
}

function quote(value: string): string {
	return JSON.stringify(value);
}

/** Narrow, in-process CDP access for one Electron webContents. */
export class BrowserCdp {
	#debugger: CdpDebugger;
	#refs = new Map<string, RefEntry>();
	#revision = 0;
	#queue: Promise<unknown> = Promise.resolve();
	#onMessage: CdpEventListener;
	#ready: Promise<void>;
	#ownsAttachment = false;
	#commandTimeoutMs: number;

	constructor(contents: CdpWebContents, { commandTimeoutMs = CDP_COMMAND_TIMEOUT_MS }: { commandTimeoutMs?: number } = {}) {
		this.#debugger = contents.debugger;
		if (!Number.isFinite(commandTimeoutMs) || commandTimeoutMs <= 0) throw new RangeError('CDP command timeout must be positive');
		this.#commandTimeoutMs = commandTimeoutMs;
		if (this.#debugger.isAttached()) throw new Error('Browser debugging is already attached');
		this.#debugger.attach('1.3');
		this.#ownsAttachment = true;
		this.#onMessage = (_event, method) => {
			if (method === 'Page.frameNavigated' || method === 'Page.navigatedWithinDocument' || method === 'Page.loadEventFired'
				|| method === 'DOM.documentUpdated' || method === 'DOM.attributeModified' || method === 'DOM.childNodeCountUpdated'
				|| method === 'DOM.childNodeInserted' || method === 'DOM.childNodeRemoved' || method === 'DOM.characterDataModified'
				|| method === 'Runtime.executionContextCreated' || method === 'Runtime.executionContextDestroyed'
				|| method === 'Runtime.executionContextsCleared') {
				this.#revision += 1;
				this.#refs.clear();
			}
		};
		this.#debugger.on('message', this.#onMessage);
		this.#ready = Promise.all([
			this.#command('Page.enable'),
			this.#command('DOM.enable'),
			this.#command('Accessibility.enable'),
		]).then(() => undefined);
	}

	#command(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
		let timer: ReturnType<typeof setTimeout>;
		const response = Promise.resolve().then(() => this.#debugger.sendCommand(method, params));
		const deadline = new Promise<never>((_resolve, reject) => {
			timer = setTimeout(() => reject(new Error(`Browser CDP command timed out after ${this.#commandTimeoutMs} ms: ${method}`)), this.#commandTimeoutMs);
			timer.unref?.();
		});
		return Promise.race([response, deadline]).finally(() => clearTimeout(timer));
	}

	#serialize<T>(work: () => Promise<T>): Promise<T> {
		const result = this.#queue.then(work, work);
		this.#queue = result.catch(() => undefined);
		return result;
	}

	async snapshot(): Promise<{ snapshot: string; refs: number; revision: number }> {
		return this.#serialize(async () => {
			await this.#ready;
			const { nodes } = await this.#command('Accessibility.getFullAXTree') as { nodes?: AxNode[] };
			const tree = Array.isArray(nodes) ? nodes : [];
			const children = new Map<string, AxNode[]>();
			for (const node of tree) {
				if (!node.parentId) continue;
				const group = children.get(node.parentId) ?? [];
				group.push(node);
				children.set(node.parentId, group);
			}
			this.#refs.clear();
			const lines: string[] = [];
				const generation = randomBytes(16).toString('hex');
				let sequence = 0;
				const visited = new Set<string>();
				const visit = (node: AxNode, depth: number) => {
					if (visited.has(node.nodeId)) return;
					visited.add(node.nodeId);
					if (!node.ignored) {
						const role = valueOf(node.role);
						const name = valueOf(node.name);
						if (ACTIONABLE_ROLES.has(role) && node.backendDOMNodeId) {
							if (sequence >= 999_999) throw new Error('Browser snapshot has too many actionable elements');
							const ref = `@e${generation}-${++sequence}`;
							const label = name || '(unlabeled)';
							this.#refs.set(ref, { nodeId: node.nodeId, backendNodeId: node.backendDOMNodeId, role, name: label });
							lines.push('  '.repeat(Math.min(depth, 12)) + '- ' + role + ' ' + quote(label) + ' [ref=' + ref + ']');
						} else if ((role === 'heading' || CONTEXT_ROLES.has(role)) && name) {
							lines.push('  '.repeat(Math.min(depth, 12)) + '- ' + role + ' ' + quote(name));
						}
					}
					for (const child of children.get(node.nodeId) ?? []) visit(child, depth + (node.ignored ? 0 : 1));
				};
				for (const node of tree) if (!node.parentId) visit(node, 0);
				return { snapshot: lines.join('\n').slice(0, 24_000), refs: this.#refs.size, revision: this.#revision };
		});
	}

	async screenshot(): Promise<{ mediaType: 'image/png'; data: string }> {
		return this.#serialize(async () => {
			await this.#ready;
			const result = await this.#command('Page.captureScreenshot', {
				format: 'png',
				fromSurface: true,
				captureBeyondViewport: false,
			});
			if (typeof result.data !== 'string') throw new Error('Browser screenshot was empty');
			return { mediaType: 'image/png', data: result.data };
		});
	}

	async selection(): Promise<string> {
		return this.#serialize(async () => {
			await this.#ready;
			const response = await this.#command('Runtime.evaluate', {
				expression: 'window.getSelection()?.toString().trim() ?? ""',
				returnByValue: true,
				allowUnsafeEvalBlockedByCSP: false,
				userGesture: false,
				silent: true,
			});
			const result = response.result as { value?: unknown } | undefined;
			return typeof result?.value === 'string' ? [...result.value].slice(0, 12_000).join('') : '';
		});
	}

	async #box(ref: string): Promise<{ entry: RefEntry; x: number; y: number }> {
		const entry = this.#refs.get(ref);
		if (!entry) throw new Error('Browser element reference expired; read a fresh snapshot');
		await this.#command('DOM.scrollIntoViewIfNeeded', { backendNodeId: entry.backendNodeId });
		const result = await this.#command('DOM.getBoxModel', { backendNodeId: entry.backendNodeId });
		const point = centerOf(result.model as Record<string, unknown>);
		return { entry, ...point };
	}

	async click(ref: string): Promise<{ clicked: string; role: string; name: string }> {
		return this.#serialize(async () => {
			await this.#ready;
			const { entry, x, y } = await this.#box(ref);
			await this.#command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
			await this.#command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
			await this.#command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
			return { clicked: ref, role: entry.role, name: entry.name };
		});
	}

	async type(ref: string, text: string): Promise<{ typed: string; characters: number }> {
		return this.#serialize(async () => {
			await this.#ready;
			if (typeof text !== 'string' || text.length > MAX_TYPE_LENGTH) throw new TypeError('Text is too long');
			const { x, y } = await this.#box(ref);
			await this.#command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
			await this.#command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
			await this.#command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
			await this.#command('Input.insertText', { text });
			return { typed: ref, characters: [...text].length };
		});
	}

	async fill(ref: string, text: string): Promise<{ typed: string; characters: number }> {
		return this.#serialize(async () => {
			await this.#ready;
			if (typeof text !== 'string' || text.length > MAX_TYPE_LENGTH) throw new TypeError('Text is too long');
			const { entry, x, y } = await this.#box(ref);
			if (!['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(entry.role)) throw new TypeError('Reference is not a text field');
			await this.#command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
			await this.#command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
			await this.#command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
			const modifier = process.platform === 'darwin' ? 4 : 2;
			await this.#command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'A', code: 'KeyA', modifiers: modifier });
			await this.#command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'A', code: 'KeyA', modifiers: modifier });
			await this.#command('Input.insertText', { text });
			return { typed: ref, characters: [...text].length };
		});
	}

	dispose(): void {
		this.#debugger.removeListener('message', this.#onMessage);
		this.#refs.clear();
		if (this.#ownsAttachment && this.#debugger.isAttached()) this.#debugger.detach();
		this.#ownsAttachment = false;
	}
}
