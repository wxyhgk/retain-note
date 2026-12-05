// From Ramet: packages/web/src/App.tsx (SIDEBAR_W_MIN, SIDEBAR_W_MAX, clampSidebarW; AGPL).
/**
 * The left column's numbers, apart from shell/sidebar-edge.ts for what is drawn on the server too (the script
 * page/render.tsx puts in the page, the bar's button): how wide it may be dragged, as Ramet's, and the key that folds it (common/shortcuts.ts lists it as APP_KEYS.toggleSidebar).
 */
export const SIDEBAR_WIDTH = { min: 180, max: 480 } as const;

/** ⌘\ (Ctrl+\ elsewhere), as Notion's and Ramet's. */
export const SIDEBAR_KEY = 'Mod-\\';

export function clampSidebarWidth(width: number): number {
	return Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, Math.round(width)));
}
