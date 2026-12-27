import { Mods, modsRoot } from '../mods/mods.mjs';
import { createModsCapability } from '../mods/mods-capability.mjs';
import { modsRoutes } from '../routes/mods.mjs';

export const modsModule = {
	name: 'mods',
	requires: ['projectRoot', 'capabilities', 'warn'],
	provides: ['mods'],
	install: installMods,
	routes: [
		{ register: modsRoutes, requires: ['mods', 'capabilities', 'aiSide'] },
	],
};

function installMods({ projectRoot, capabilities, warn }, life) {
	// 改装: changes to the RetainNote itself (by an AI of its panel, or by hand), kept beside its code, out of git
	// (RETAINNOTE_MODS_DIR elsewhere: the browser tests' are their own root's); each change a version, undoable.
	const mods = new Mods({ root: modsRoot(projectRoot), warn });
	capabilities.register(createModsCapability({ mods }));
	const unfollowMods = mods.follow();
	life.onClose(() => unfollowMods.then(stop => stop()));
	return { mods };
}
