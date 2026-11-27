/**
 * Whether `address` is of this machine: what a test server may reach (a stand-in's), never a real service (a model's,
 * QQ's). Used by those asked with `localOnly`.
 */
export const onThisMachine = (address) => {
	try {
		return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(address).hostname);
	} catch {
		return false;
	}
};
