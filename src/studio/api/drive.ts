import { jsonOptions, request, sendFile, type UploadOptions } from './http.ts';

/** The drive (资料库, drive.mjs): which folder it is; `root` null until one is chosen. */
export type DriveInfo = { root: string | null; name: string | null; fixed: boolean; cancelled?: boolean };

export type DriveEntry = { path: string; kind: 'file' | 'directory'; size?: number; modified: number };

export function driveInfo(): Promise<DriveInfo> {
	return request('/api/studio/drive');
}

/** Asks for the drive's folder with the system's dialog; `cancelled` when none was picked. */
export function chooseDriveFolder(): Promise<DriveInfo> {
	return request('/api/studio/drive/choose', jsonOptions('POST', {}));
}

/** Makes the folder at `path` (typed out) the drive. */
export function setDriveFolder(path: string): Promise<DriveInfo> {
	return request('/api/studio/drive/root', jsonOptions('POST', { path }));
}

export async function listDrive(folder: string): Promise<DriveEntry[]> {
	return (await request<{ entries: DriveEntry[] }>(`/api/studio/drive/list?${new URLSearchParams({ path: folder })}`)).entries;
}

/** Where a file of the drive is read from. */
export function driveFileUrl(path: string): string {
	return `/api/studio/drive/files/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function uploadDriveFile(folder: string, file: File, options: UploadOptions = {}): Promise<{ path: string; size: number }> {
	const query = new URLSearchParams({ folder, name: file.name });
	if (options.replace) query.set('replace', '1');
	return sendFile(`/api/studio/drive/upload?${query}`, file, options);
}

export function createDriveFolder(path: string): Promise<{ path: string }> {
	return request('/api/studio/drive/folders', jsonOptions('POST', { path }));
}

export function moveDriveFile(from: string, to: string): Promise<{ path: string }> {
	return request('/api/studio/drive/move', jsonOptions('POST', { from, to }));
}

export function trashDriveFile(path: string): Promise<{ path: string; trashed: string }> {
	return request('/api/studio/drive/trash', jsonOptions('POST', { path }));
}

export function restoreDriveFile(trashed: string): Promise<{ path: string }> {
	return request('/api/studio/drive/restore', jsonOptions('POST', { trashed }));
}

export function revealDriveFile(path: string): Promise<{ path: string }> {
	return request('/api/studio/drive/reveal', jsonOptions('POST', { path }));
}

/** A file of the drive whose name (`inName`) or words hold what was searched for. */
export type DriveSearchResult = { path: string; inName: boolean; snippet?: string };

/** Files of the drive by name and words; `indexing` while its text is still being read. */
export function searchDrive(query: string, signal?: AbortSignal): Promise<{ results: DriveSearchResult[]; indexing: boolean }> {
	return request(`/api/studio/drive/search?${new URLSearchParams({ q: query })}`, { signal });
}
