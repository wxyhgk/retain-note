import { resolve } from 'node:path';
import { chatsRootOf } from '../../../articles/bundle-paths.mjs';
import { LocaleSettings } from '../locale-settings.mjs';
import { PluginSettings } from '../plugin-settings.mjs';
import { EmbeddingSettings } from '../semantic/embedding-settings.mjs';
import { AppearanceSettings } from '../appearance-settings.mjs';
import { AuthorPrefs } from '../author-prefs.mjs';
import { DevicesHere } from '../devices-here.mjs';
import { prefRoutes } from '../routes/prefs.mjs';
import { deviceRoutes } from '../routes/devices.mjs';
import { settingRoutes } from '../routes/settings.mjs';

export function installSettings({ blogRoot, settingsFile }, life) {
	// Those turned off in the RetainNote (插件) are not applied.
	const pluginSettings = new PluginSettings(settingsFile);
	const localeSettings = new LocaleSettings(settingsFile);
	const appearanceSettings = new AppearanceSettings(settingsFile);
	// What follows the author from device to device: the starred models, the left column, each conversation's unsent words.
	const authorPrefs = new AuthorPrefs({ settingsFile, draftsFile: resolve(chatsRootOf(blogRoot), 'drafts.json') });
	// Who has the RetainNote open now (this machine's windows, other devices) and what each looks at.
	const devicesHere = new DevicesHere();
	const embeddingSettings = new EmbeddingSettings(settingsFile);
	life.routes(settingRoutes, prefRoutes, deviceRoutes);
	return { localeSettings, appearanceSettings, authorPrefs, devicesHere, embeddingSettings, pluginSettings };
}
