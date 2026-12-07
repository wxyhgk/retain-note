import { CapabilityError } from './registry.mjs';

/**
 * A capability package of the AI's process, in the main side's registry (docs/plans/agent-process.md): the registry is
 * the main side's, but the AI's own capabilities (settings, the ACP catalogue, a conversation's files) run where the AI
 * is. What crosses is what describes the package (`describePackage`: its operations without their code, its control
 * nodes without their mappings); the main side makes of it a package whose code asks the AI's process
 * (`remotePackage`), and the AI's process runs it (`packageRunner`).
 */

/** What describes a package, as data. */
export function describePackage({ id, version, operations, nodes = {} }) {
	return {
		id,
		version,
		operations: Object.fromEntries(Object.entries(operations).map(([name, { description, access, permission, inputSchema }]) => [
			name, { description, access, ...(permission ? { permission } : {}), inputSchema },
		])),
		nodes: Object.fromEntries(Object.entries(nodes).map(([path, { read, write, action, schema }]) => [
			path, { ...(read ? { read } : {}), ...(write ? { write } : {}), ...(action ? { action } : {}), ...(schema ? { schema } : {}) },
		])),
	};
}

/**
 * The package described, its code asking `remote` (the AI's process).
 * @param {ReturnType<typeof describePackage>} described
 * @param {{
 *   execute(operation: string, input: unknown, context: any): Promise<unknown>,
 *   select(packageId: string, path: string, value: unknown): Promise<unknown>,
 *   input(packageId: string, path: string, value: unknown): Promise<unknown>,
 * }} remote
 */
export function remotePackage(described, remote) {
	return {
		id: described.id,
		version: described.version,
		operations: Object.fromEntries(Object.entries(described.operations).map(([name, operation]) => [
			name, { ...operation, execute: (input, context) => remote.execute(`${described.id}.${name}`, input, context) },
		])),
		nodes: Object.fromEntries(Object.entries(described.nodes).map(([path, node]) => [
			path, node.action ? node : {
				...node,
				select: (value) => remote.select(described.id, path, value),
				...(node.write ? { input: (value) => remote.input(described.id, path, value) } : {}),
			},
		])),
	};
}

/** Runs the packages described here for the main side: an operation, a node's mappings. */
export function packageRunner() {
	const packages = new Map();
	const node = (packageId, path) => {
		const found = packages.get(packageId)?.nodes?.[path];
		if (!found) throw Object.assign(new Error(`No control ${path} of ${packageId}`), { statusCode: 404 });
		return found;
	};
	return {
		/** `definition` run here; what describes it, to register on the main side. */
		add(definition) {
			packages.set(definition.id, definition);
			return describePackage(definition);
		},
		remove(id) {
			packages.delete(id);
		},
		execute(operationId, input, context) {
			const at = operationId.lastIndexOf('.');
			const operation = packages.get(operationId.slice(0, at))?.operations?.[operationId.slice(at + 1)];
			if (!operation) throw Object.assign(new Error(`No capability ${operationId}`), { statusCode: 404, code: 'unavailable', name: 'CapabilityError' });
			return operation.execute(input, context);
		},
		select: (packageId, path, value) => node(packageId, path).select(value),
		input: (packageId, path, value) => node(packageId, path).input(value),
	};
}

/** A CapabilityError sent across (rpc.mjs), made again as one: the registry's callers tell its codes apart. */
export function reviveCapabilityError(json) {
	return json?.name === 'CapabilityError' ? Object.assign(new CapabilityError(json.code, json.message), json.statusCode ? { statusCode: json.statusCode } : {}) : null;
}
