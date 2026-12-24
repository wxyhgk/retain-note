import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsx from 'react/jsx-runtime';
import * as i18n from '@blog/i18n/index.mjs';
import { applyView, onViewFailure, prepareView } from './views';
import { updatePath, views } from './catalog.mjs';

type Module = Record<string, unknown>;
type Selection = { active: number; pending: number };
type Manifest = { api: number; token: string; modules: Record<string, Selection> };

const address = (id: string, version: number) => updatePath + id + '/' + version;

/** Loaded after the first editable page. Never replace the React runtime,
 * locale, view stores or conversation streams along with their consumers. */
export function followUpdates(): () => void {
	const shared = { react: React, 'react-dom': ReactDOM, 'react/jsx-runtime': jsx, '@blog/i18n/index.mjs': i18n };
	Reflect.set(globalThis, Symbol.for('retainnote.view.shared'), shared);
	const loaded = new Map<string, { version: number; module: Module | null }>();
	const rejected = new Set<string>();
	let stopped = false;
	let timer: ReturnType<typeof setTimeout>;
	let token = '';
	async function report(id: string, version: number, ok: boolean) {
		const response = await fetch(address(id, version) + (ok ? '/ok' : '/failed'), {
			method: 'POST', headers: { 'X-RetainNote-Update': token }, signal: AbortSignal.timeout(5000),
		});
		if (!response.ok) throw new Error('Update acknowledgement: ' + response.status);
	}
	const unsubscribe = onViewFailure((id, module, error) => {
		const entry = loaded.get(id);
		if (entry?.module !== module) return;
		console.warn('[updates]', id, error);
		rejected.add(address(id, entry.version));
		loaded.delete(id);
		void report(id, entry.version, false).catch(console.warn);
	});

	async function change(id: string, version: number, pending: boolean) {
		const url = address(id, version);
		if (rejected.has(url)) return report(id, version, false);
		const before = loaded.get(id)?.version ?? 0;
		if (version !== before) {
			try {
				let module: Module | null = null;
				if (version) {
					await prepareView(id);
					const next = await import(/* @vite-ignore */ url + '.mjs');
					if (!next.useInstalledView) module = next;
				}
				if (stopped) return;
				await applyView(id, module);
				loaded.set(id, { version, module });
			} catch (error) {
				if ((error as { code?: string })?.code === 'UPDATE_BUSY') return;
				console.warn('[updates]', id, error);
				if (!version) return;
				rejected.add(url);
				return report(id, version, false);
			}
		}
		// A lost acknowledgement is retried without mounting twice.
		if (pending) await report(id, version, true);
	}

	async function poll() {
		try {
			const response = await fetch(updatePath + 'manifest', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
			if (response.status === 403 || response.status === 404) return stop();
			if (!response.ok) throw new Error('Update manifest: ' + response.status);
			const manifest: Manifest = await response.json();
			if (manifest.api !== 1 || stopped) return;
			token = manifest.token;
			for (const id of Object.keys(views)) {
				const { active, pending } = manifest.modules[id] ?? { active: 0, pending: 0 };
				if (![active, pending].every((v) => Number.isSafeInteger(v) && v >= 0)) continue;
				// Establish a known good baseline even if a candidate was waiting at startup.
				if (!loaded.has(id) && active && pending) await change(id, active, false).catch(console.warn);
				await change(id, pending || active, Boolean(pending)).catch(console.warn);
			}
		} catch (error) {
			if (!stopped) console.warn('[updates]', error);
		} finally {
			if (!stopped) timer = setTimeout(poll, 2000);
		}
	}
	function stop() {
		stopped = true;
		clearTimeout(timer);
		unsubscribe();
		window.removeEventListener('pagehide', stop);
	}
	window.addEventListener('pagehide', stop);
	void poll();
	return stop;
}
