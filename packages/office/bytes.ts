/**
 * What the first bytes of a Word or Excel file tell before it is parsed: an OLE2 container (an old `.xls`, `.doc`, or a
 * file saved with a password, which keeps its package encrypted inside one).
 */

// From Kettu: src/renderer/src/features/files/office-bytes.ts (AGPL-3.0, THIRD_PARTY_NOTICES.md)

/** Past this many bytes a Word or Excel file is not drawn in the page (parsing it would take the page's memory). */
export const OFFICE_PREVIEW_LIMIT = 25_000_000;

const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
/** The stream a password-protected Office file keeps its package in, named in UTF-16. */
const ENCRYPTED_PACKAGE = Array.from('EncryptedPackage', (char) => char.charCodeAt(0));

/** Whether the bytes are an OLE2 container, which holds legacy and password-protected files. */
export function isOle2(bytes: Uint8Array): boolean {
	return OLE2.every((byte, i) => bytes[i] === byte);
}

/** Whether an OLE2 container holds a password-protected Office package. */
export function holdsEncryptedPackage(bytes: Uint8Array): boolean {
	const [first = 0] = ENCRYPTED_PACKAGE;
	for (let at = bytes.indexOf(first); at >= 0; at = bytes.indexOf(first, at + 1)) {
		if (ENCRYPTED_PACKAGE.every((byte, i) => bytes[at + 2 * i] === byte && bytes[at + 2 * i + 1] === 0)) return true;
	}
	return false;
}

/** Why a Word or Excel file was not drawn: it has a password, is no file of its kind, or could not be read. */
export type DocumentFailure = 'encrypted' | 'invalid' | 'unreadable';
