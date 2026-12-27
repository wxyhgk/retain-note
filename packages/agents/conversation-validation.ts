import { z } from 'zod';

import type {
	AsideRecord,
	ConversationItem,
	ConversationOption,
	ConversationRecord,
	ConversationRecordRead,
	FormField,
	FormSchema,
	Subagent,
	ToolContent,
	TurnRecord,
} from '@blog/agent-protocol/conversation.ts';
import type { ImportedSession as SessionImportResult } from './session-importers.mjs';

// Keep unknown fields so reading an older record does not erase fields added by a newer writer.
const stringOrNull = z.string().nullable();
const stringArray = z.array(z.string());
const numberArray = z.array(z.number());

const formFieldSchema: z.ZodType<FormField> = z
	.object({
		type: z.string(),
		title: z.string().optional(),
		description: z.string().optional(),
		oneOf: z
			.array(z.object({ const: z.string(), title: z.string().optional(), description: z.string().optional() }).passthrough())
			.optional(),
		items: z
			.object({
				anyOf: z
					.array(z.object({ const: z.string(), title: z.string().optional(), description: z.string().optional() }).passthrough())
					.optional(),
			})
			.passthrough()
			.optional(),
	})
	.passthrough();

const formSchema: z.ZodType<FormSchema> = z
	.object({
		type: z.literal('object'),
		properties: z.record(z.string(), formFieldSchema),
		required: stringArray.optional(),
	})
	.passthrough();

const toolContentSchema: z.ZodType<ToolContent> = z.discriminatedUnion('type', [
	z.object({ type: z.literal('content'), content: z.object({ type: z.string(), text: z.string().optional() }).passthrough() }).passthrough(),
	z.object({
		type: z.literal('diff'),
		path: z.string(),
		oldText: stringOrNull.optional(),
		newText: z.string(),
		line: z.number().optional(),
	}).passthrough(),
	z.object({ type: z.literal('terminal'), terminalId: z.string() }).passthrough(),
]);

const subagentSchema: z.ZodType<Subagent> = z
	.object({
		id: z.string(),
		name: z.string(),
		task: z.string(),
		status: z.enum(['waiting', 'running', 'completed', 'failed', 'interrupted']),
		model: z.string(),
		step: z.number().nullable(),
		steps: z.array(z.object({ title: z.string(), kind: z.string(), failed: z.boolean() }).passthrough()),
		toolUses: z.number(),
		turns: z.number(),
		tokens: z.number(),
		cost: z.number(),
		doing: z.string(),
		output: z.string(),
		error: z.string(),
		startedAt: z.number(),
		endedAt: z.number().nullable(),
	})
	.passthrough();

const turnRecordSchema: z.ZodType<TurnRecord> = z
	.object({
		startedAt: z.number(),
		endedAt: z.number().optional(),
		ended: z.enum(['done', 'stopped', 'failed']).optional(),
		agent: z.object({ id: z.string(), name: z.string() }).passthrough().optional(),
		model: z.object({ value: z.string(), name: z.string() }).passthrough().optional(),
		usage: z
			.object({
				input: z.number(),
				output: z.number(),
				cacheRead: z.number(),
				cacheWrite: z.number(),
				tokens: z.literal(true).optional(),
				cacheReported: z.boolean().optional(),
				model: z.string().optional(),
				cost: z.object({ amount: z.number(), currency: z.string() }).passthrough().optional(),
			})
			.passthrough()
			.optional(),
	})
	.passthrough();

const changedFilesSchema = z.array(z.object({
	path: z.string(),
	status: z.enum(['added', 'changed', 'deleted']),
	added: z.number().optional(),
	removed: z.number().optional(),
	copied: z.boolean(),
}).passthrough());

const conversationItemSchema: z.ZodType<ConversationItem> = z.discriminatedUnion('kind', [
	z.object({
		kind: z.literal('user'),
		id: z.string(),
		text: z.string(),
		context: z
			.object({
				article: stringOrNull,
				selection: stringOrNull,
				selectionText: z.string().optional(),
				selectionTextCut: z.boolean().optional(),
				mentions: stringArray,
				articleSlug: stringOrNull.optional(),
				mentionSlugs: stringArray.optional(),
				widgets: stringArray.optional(),
				opinions: stringArray.optional(),
			})
			.passthrough()
			.optional(),
		steer: z.boolean().optional(),
		quotes: stringArray.optional(),
		pictures: stringArray.optional(),
		files: stringArray.optional(),
		pastes: stringArray.optional(),
		checkpoint: z.string().optional(),
		workspaceCheckpoint: z.string().optional(),
		turn: turnRecordSchema.optional(),
	}).passthrough(),
	z.object({ kind: z.literal('message'), id: z.string(), text: z.string(), messageId: stringOrNull.optional(), quiet: z.number().optional(), speaker: z.object({ id: z.string(), name: z.string() }).optional() }).passthrough(),
	z.object({ kind: z.literal('attachment'), id: z.uuid(), name: z.string().min(1), size: z.number().int().nonnegative() }).passthrough(),
	z.object({ kind: z.literal('thought'), id: z.string(), text: z.string(), messageId: stringOrNull.optional() }).passthrough(),
	z.object({
		kind: z.literal('tool'),
		id: z.string(),
		title: z.string(),
		toolKind: z.string(),
		status: z.enum(['pending', 'in_progress', 'completed', 'failed', 'interrupted']),
		content: z.array(toolContentSchema),
		locations: z.array(z.object({ path: z.string(), line: z.number().nullable().optional() }).passthrough()),
		rawInput: z.unknown(),
		rawOutput: z.unknown().optional(),
		output: z.string(),
		exitCode: z.number().nullable(),
		subagents: z.array(subagentSchema).optional(),
		startedAt: z.number().optional(),
		endedAt: z.number().optional(),
	}).passthrough(),
	z.object({
		kind: z.literal('plan'),
		id: z.string(),
		entries: z.array(z.object({ content: z.string(), priority: z.string(), status: z.enum(['pending', 'in_progress', 'completed']) }).passthrough()),
	}).passthrough(),
	z.object({ kind: z.literal('compaction'), id: z.string(), status: z.string(), error: z.string(), summary: z.string() }).passthrough(),
	z.object({
		kind: z.literal('question'),
		id: z.string(),
		toolCallId: stringOrNull,
		message: z.string(),
		schema: formSchema,
		answer: z
			.union([
				z.object({ action: z.literal('accept'), content: z.record(z.string(), z.unknown()) }).passthrough(),
				z.object({ action: z.enum(['decline', 'cancel']) }).passthrough(),
			])
			.nullable(),
	}).passthrough(),
	z.object({
		kind: z.literal('permission'),
		id: z.string(),
		title: z.string(),
		toolCallId: stringOrNull,
		options: z.array(z.object({ optionId: z.string(), name: z.string(), kind: z.enum(['allow_once', 'allow_always', 'reject_once', 'reject_always']) }).passthrough()),
		chosen: z.string().nullable(),
	}).passthrough(),
	z.object({
		kind: z.literal('notice'),
		id: z.string(),
		severity: z.string(),
		title: z.string(),
		description: z.string(),
		resume: z.boolean().optional(),
		passing: z.boolean().optional(),
		retry: z.object({ attempt: z.number(), max: z.number(), delayMs: z.number(), at: z.number() }).passthrough().optional(),
	}).passthrough(),
	z.object({ kind: z.literal('stop'), id: z.string(), reason: z.string() }).passthrough(),
	z.object({
		kind: z.literal('error'),
		id: z.string(),
		message: z.string(),
		refused: z.literal(true).optional(),
		limit: z.object({ resetAt: z.number().nullable(), auto: z.boolean(), resumed: z.boolean().optional() }).passthrough().optional(),
	}).passthrough(),
	z.object({
		kind: z.literal('changes'),
		id: z.string(),
		from: z.string(),
		to: z.string(),
		files: changedFilesSchema,
		undone: stringArray.optional(),
		workspace: z.object({ from: z.string(), to: z.string(), files: changedFilesSchema, undone: stringArray.optional() }).passthrough().optional(),
	}).passthrough(),
	z.object({ kind: z.literal('memory'), id: z.string(), text: z.string(), quote: z.string(), kept: z.literal(true).optional() }).passthrough(),
	z.object({
		kind: z.literal('remembered'),
		id: z.string(),
		changes: z.array(z.object({
			path: z.string(),
			before: stringOrNull,
			after: stringOrNull,
			added: stringArray,
			removed: stringArray,
			more: z.number().optional(),
			large: z.literal(true).optional(),
		}).passthrough()),
		undone: z.literal(true).optional(),
		kept: stringArray.optional(),
	}).passthrough(),
	z.object({
		kind: z.literal('notified'),
		id: z.string(),
		notice: z.string(),
		title: z.string(),
		body: z.string(),
		at: z.number(),
		conversation: stringOrNull.optional(),
		page: stringOrNull.optional(),
		inbox: z.string().optional(),
		outcome: z.string().optional(),
		told: z.boolean().optional(),
	}).passthrough(),
]);

const conversationOptionSchema: z.ZodType<ConversationOption> = z
	.object({
		id: z.string(),
		name: z.string(),
		description: stringOrNull.optional(),
		category: stringOrNull.optional(),
		type: z.enum(['select', 'boolean']),
		currentValue: z.union([z.string(), z.boolean()]),
		options: z
			.array(
				z.union([
					z.object({ value: z.string(), name: z.string(), description: stringOrNull.optional() }).passthrough(),
					z.object({
						group: z.string(),
						name: z.string(),
						options: z.array(z.object({ value: z.string(), name: z.string(), description: stringOrNull.optional() }).passthrough()),
					}).passthrough(),
				]),
			)
			.optional(),
	})
	.passthrough();

const asideRecordSchema: z.ZodType<AsideRecord> = z
	.object({
		id: z.string(),
		item: z.string(),
		selected: z.string(),
		created: z.string(),
		turns: z.array(z.object({ question: z.string(), answer: z.string(), failed: z.string().optional() }).passthrough()),
		kind: z.literal('opinion').optional(),
		by: z.object({ agentId: z.string(), agent: z.string(), value: z.string(), model: z.string() }).passthrough().optional(),
		told: z.number().optional(),
	})
	.passthrough();

const conversationGoalSchema = z.object({ objective: z.string(), status: z.enum(['active', 'paused']), updated: z.string() }).passthrough();
const forkOriginSchema = z.object({ conversationId: z.string(), itemId: z.string() }).passthrough();
const delegatedFromSchema = z.object({ conversationId: z.string(), delegationId: z.string(), title: z.string().optional() }).passthrough();
const groupChatSchema = z.object({
	members: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })).min(2).max(4),
	maxRounds: z.number().int().min(1).max(10),
	round: z.number().int().min(0).max(10),
	currentAgentId: stringOrNull,
	roomState: z.enum(['waiting', 'running', 'stopped']),
}).passthrough();
const importedMetadataSchema = z.object({ from: z.enum(['claude-code', 'codex', 'pi', 'opencode']), session: z.string(), model: stringOrNull }).passthrough();

const conversationRecordSchema = z
	.object({
		id: z.string(),
		agent: z.object({ id: z.string(), name: z.string() }).passthrough(),
		acpSessionId: stringOrNull,
		handoffPending: z.literal(true).optional(),
		cwd: z.string(),
		slug: stringOrNull,
		title: z.string(),
		named: z.literal(true).optional(),
		aiTitled: z.literal(true).optional(),
		created: z.string(),
		updated: z.string(),
		service: stringOrNull,
		shellSandbox: z.boolean().optional(),
		configOptions: z.array(conversationOptionSchema),
		items: z.array(conversationItemSchema),
		pageThrough: stringOrNull,
		asides: z.array(asideRecordSchema).optional(),
		goal: conversationGoalSchema.optional(),
		forkOrigin: forkOriginSchema.optional(),
		delegatedFrom: delegatedFromSchema.optional(),
		groupChat: groupChatSchema.optional(),
		restarts: numberArray.optional(),
		imported: importedMetadataSchema.optional(),
		modelSwitchFailed: z.boolean().optional(),
		queuedPrompts: z.array(z.object({
			id: z.string(),
			createdAt: z.number().finite(),
			delivery: z.enum(['pending', 'outcome-unknown']),
			text: z.string(),
			context: z.record(z.string(), z.unknown()),
			with: z.object({ pictures: stringArray, files: stringArray, quotes: stringArray, pastes: stringArray }),
			desktop: z.boolean(),
		})).max(20).optional(),
	})
	.passthrough() satisfies z.ZodType<ConversationRecord>;

const conversationRecordReadSchema = conversationRecordSchema
	.omit({ id: true })
	.partial({ acpSessionId: true, slug: true, updated: true, service: true, configOptions: true, pageThrough: true })
	.extend({ goal: conversationGoalSchema.nullable().optional() });

const importedUiMessageSchema = z
	.object({
		role: z.enum(['user', 'assistant', 'tool']),
		content: z.string(),
		createdAt: z.string(),
		toolName: z.string().optional(),
		toolCallId: z.string().optional(),
		toolArgs: z.unknown().optional(),
		isError: z.boolean().optional(),
	})
	.passthrough();

const importedSessionSchema: z.ZodType<SessionImportResult> = z
	.object({
		session: z.object({
			title: z.string(),
			projectPath: stringOrNull,
			modelId: stringOrNull,
			providerId: stringOrNull,
			createdAt: z.string(),
			updatedAt: z.string(),
		}).passthrough(),
		messages: z.array(importedUiMessageSchema),
	})
	.passthrough();

/** Parses a disk record while allowing metadata omitted by older saved conversations. */
export function parseConversationRecordRead(value: unknown, id: string): ConversationRecordRead {
	const parsed = conversationRecordReadSchema.parse(value);
	const { goal, ...record } = parsed;
	return goal ? { ...record, id, goal } : { ...record, id };
}

/** Checks a record as its file will have it, before it replaces the last saved copy. */
export function validateConversationRecord(value: unknown): void {
	conversationRecordSchema.parse(value);
}

/**
 * Checks `record`, whose text is `json`, before that replaces the last saved copy. The text is parsed again (tens of
 * milliseconds for a long conversation, at each save) only when the record itself does not settle it: it holds something
 * that JSON writes otherwise (a `toJSON`, NaN), or does not pass as it is.
 */
export function validateSerializedConversationRecord(record: unknown, json: string): void {
	const written = asWritten(record);
	if (written !== OTHERWISE && conversationRecordSchema.safeParse(written).success) return;
	validateConversationRecord(JSON.parse(json));
}

/** Not to be told without parsing the text. */
const OTHERWISE = Symbol('written otherwise');

/**
 * `value` as JSON gives it back: without the properties that are undefined (one left out may be refused where one
 * undefined is not), copied only where there are some. OTHERWISE where JSON writes something else.
 */
function asWritten(value: unknown): unknown {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
	if (typeof value === 'number') return Number.isFinite(value) ? value : OTHERWISE;
	if (typeof value !== 'object' || typeof (value as { toJSON?: unknown }).toJSON === 'function') return OTHERWISE;
	if (Array.isArray(value)) {
		let copy: unknown[] | null = null;
		for (let index = 0; index < value.length; index += 1) {
			const entry = asWritten(value[index]);
			if (entry === OTHERWISE) return OTHERWISE;
			if (entry !== value[index]) (copy ??= [...value])[index] = entry;
		}
		return copy ?? value;
	}
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) return OTHERWISE;
	const from = value as Record<string, unknown>;
	let copy: Record<string, unknown> | null = null;
	for (const key of Object.keys(from)) {
		if (from[key] === undefined) {
			delete (copy ??= { ...from })[key];
			continue;
		}
		const property = asWritten(from[key]);
		if (property === OTHERWISE) return OTHERWISE;
		if (property !== from[key]) (copy ??= { ...from })[key] = property;
	}
	return copy ?? value;
}

/** Parses the provider-neutral shape returned by one of the external session readers. */
export function parseImportedSession(value: unknown): SessionImportResult {
	return importedSessionSchema.parse(value);
}

/** Checks converter output before imported items enter the persistent record. */
export function parseConversationItems(value: unknown): ConversationItem[] {
	return z.array(conversationItemSchema).parse(value);
}
