import { t } from '@blog/i18n/index.mjs';

/**
 * What an AI gives an operation, held to what the operation says it takes (its JSON schema), wherever it comes from
 * (the MCP server, the control tree, pi): the clients do not check it. A parameter it does not have is refused, not
 * left aside (`content` for `body` would make an empty page and say it is done); one written as another kind that can
 * only mean one thing is taken as meant (`"20"` for 20, a list written as its JSON); any other is refused, saying how.
 */

const refused = (message, hint) => Object.assign(new Error(message), { code: 'INVALID_ARGUMENTS', statusCode: 400, hint });

/** A list or a record written as its JSON; undefined when it is none. */
function fromJson(value, list) {
	if (typeof value !== 'string' || !(list ? /^\s*\[/u : /^\s*\{/u).test(value)) return undefined;
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

function fitted(key, value, schema) {
	const wrong = (kind) => refused(t('{key} 要写成{kind}，什么都没做', { key, kind }), schema.description);
	if (value === null) return value;
	switch (schema.type) {
		case 'string':
			if (typeof value === 'number' || typeof value === 'boolean') return String(value);
			if (typeof value !== 'string') throw wrong(t('文字'));
			return value;
		case 'number':
		case 'integer':
			if (typeof value === 'number') return value;
			if (typeof value !== 'string' || !value.trim() || !Number.isFinite(Number(value))) throw wrong(t('数字'));
			return Number(value);
		case 'boolean':
			if (typeof value === 'boolean') return value;
			if (value === 'true' || value === 'false') return value === 'true';
			throw wrong('true / false');
		case 'array': {
			const list = Array.isArray(value) ? value : fromJson(value, true);
			if (Array.isArray(list)) return list;
			// Words with commas between, as the command line takes them.
			if (schema.items?.type === 'string' && typeof value === 'string') return value.split(/[,，]/u).map((item) => item.trim()).filter(Boolean);
			throw wrong(t('列表'));
		}
		case 'object': {
			const record = typeof value === 'object' && !Array.isArray(value) ? value : fromJson(value, false);
			if (!record) throw wrong(t('{"名字": 值} 这样'));
			return record;
		}
		default:
			return value;
	}
}

/** The arguments as the operation takes them; refused when they are not (nothing is done then). */
export function fittedArguments(operation, args) {
	const { properties } = operation.input;
	const given = Object.entries(args ?? {}).filter(([, value]) => value !== undefined);
	const strange = given.map(([key]) => key).filter((key) => !Object.hasOwn(properties, key));
	if (strange.length) {
		const allowed = Object.keys(properties);
		throw refused(t('{operation} 没有参数 {names}，什么都没做', { operation: operation.name, names: strange.join(t('、')) }), allowed.length ? t('能用的参数：{allowed}', { allowed: allowed.join(t('、')) }) : t('它不要参数'));
	}
	return Object.fromEntries(given.map(([key, value]) => {
		const schema = properties[key];
		const fit = fitted(key, value, schema);
		// What each of a list may say, where the schema says it all (edit_blocks says it better itself: by its `op`).
		if (Array.isArray(fit) && schema.items?.additionalProperties === false && !schema.items.properties.op) {
			const allowed = Object.keys(schema.items.properties);
			fit.forEach((item, index) => {
				const odd = item && typeof item === 'object' ? Object.keys(item).filter((name) => item[name] !== undefined && !allowed.includes(name)) : [];
				if (odd.length) throw refused(t('{key} 的第 {index} 条不认识 {names}，什么都没做', { key, index: index + 1, names: odd.join(t('、')) }), t('能写：{allowed}', { allowed: allowed.join(t('、')) }));
			});
		}
		return [key, fit];
	}));
}
