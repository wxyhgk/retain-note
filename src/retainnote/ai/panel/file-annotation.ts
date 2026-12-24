import type { FileAnchor } from './annotations';

let receive: ((file: FileAnchor) => void) | undefined;

export function onFileAnnotation(handler: (file: FileAnchor) => void) {
	receive = handler;
}

/** Like the file editor's existing selection action, this never saves or closes a dirty editor. */
export function annotateFile(file: FileAnchor): void {
	if (file.text.trim()) receive?.(file);
}
