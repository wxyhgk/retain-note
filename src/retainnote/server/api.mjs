export { RetainNoteApi } from './router.mjs';
export { reply, refuse, sendJson, decodePathComponent, sendFile, sendEvents } from './api-shared.mjs';

/**
 * @typedef {object} ApiContext
 * @property {Record<string, string>} params the path's named segments, decoded
 * @property {URLSearchParams} query
 * @property {string} path the path under /api/retainnote, as sent
 * @property {import('node:http').IncomingMessage} request
 * @property {import('node:http').ServerResponse} response
 * @property {() => Promise<any>} json the body, read as JSON (up to 5 MB)
 */
