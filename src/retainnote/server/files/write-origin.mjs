import { AsyncLocalStorage } from 'node:async_hooks';
import { isWriteOrigin } from '../../disk-change.mjs';

const origin = new AsyncLocalStorage();

export function withWriteOrigin(value, write) {
	return isWriteOrigin(value) ? origin.run(value, write) : write();
}

export function currentWriteOrigin() {
	return origin.getStore();
}
