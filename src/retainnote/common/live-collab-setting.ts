import { onPref, prefValue, setPref } from './shared-prefs';

/**
 * 实时协同（试验）, on or off (设置 › 通用 › 编辑): it follows the author from device to device (shared-prefs.ts, the
 * server's `liveCollab`); off unless turned on. Who follows it is told of a change here and of one made elsewhere.
 */
const listeners = new Set<(on: boolean) => void>();

export function liveCollabOn(): boolean {
	return prefValue<boolean>('liveCollab', false, (value) => typeof value === 'boolean');
}

export function setLiveCollab(on: boolean): void {
	if (on === liveCollabOn()) return;
	setPref('liveCollab', on);
	for (const listener of listeners) listener(on);
}

/** Told when it is turned on or off, here or on another device; returns the function that stops. */
export function onLiveCollab(listener: (on: boolean) => void): () => void {
	listeners.add(listener);
	const stop = onPref('liveCollab', (value) => listener(value === true));
	return () => {
		listeners.delete(listener);
		stop();
	};
}
