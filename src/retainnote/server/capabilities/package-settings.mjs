import { readSettings, updateSettings } from '@blog/kernel/settings-file.mjs';

function disabledFrom(settings) {
	const values = settings.capabilities?.disabled;
	return Array.isArray(values) ? values.filter((id) => typeof id === 'string') : [];
}

export class CapabilitySettings {
	#pending = Promise.resolve();

	constructor(settingsFile) {
		this.settingsFile = settingsFile;
	}

	async disabled() {
		return disabledFrom(await readSettings(this.settingsFile));
	}

	async setEnabled(registry, id, enabled) {
		// Apply the runtime switch in the same order as persisted writes.
		const update = this.#pending.then(async () => {
			await updateSettings(this.settingsFile, (settings) => {
				const disabled = new Set(disabledFrom(settings));
				if (enabled) disabled.delete(id);
				else disabled.add(id);
				return { ...settings, capabilities: { ...settings.capabilities, disabled: [...disabled].sort() } };
			});
			registry.setEnabled(id, enabled);
		});
		this.#pending = update.catch(() => {});
		return update;
	}
}
