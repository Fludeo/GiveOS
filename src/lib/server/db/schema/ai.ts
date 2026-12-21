import { v7 as uuidv7 } from 'uuid';
import { boolean, index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
import { user } from './auth';
import { businesses } from './businesses';

// ==========================================
// Domain Schema: Agent Flows, Assistant Sessions & AI Usage Ledger
// ==========================================

export const agentFlows = pgTable(
	'agent_flows',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		description: text('description'),
		isDefault: boolean('is_default').notNull().default(false),
		isActive: boolean('is_active').notNull().default(true),
		initialStateId: text('initial_state_id').notNull(),
		states: jsonb('states').$type<AgentFlowState[]>().notNull().default([]),
		publishedInitialStateId: text('published_initial_state_id'),
		publishedStates: jsonb('published_states').$type<AgentFlowState[] | null>(),
		publishedAt: timestamp('published_at', { mode: 'date' }),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [index('agent_flows_business_idx').on(table.businessId)]
);

export interface AssistantSessionMessage {
	id: string;
	role: 'user' | 'assistant';
	text: string;
	createdAt: string;
	toolsExecuted?: Array<{ name: string; args: Record<string, any>; result: any }>;
	durationMs?: number;
}

export const assistantSessions = pgTable(
	'assistant_sessions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		title: text('title').notNull().default('Nueva conversación'),
		messages: jsonb('messages').$type<AssistantSessionMessage[]>().notNull().default([]),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('assistant_sessions_business_user_idx').on(table.businessId, table.userId, table.updatedAt)
	]
);

export type AiUsageSource = 'assistant' | 'bot';

export const aiUsageLedger = pgTable(
	'ai_usage_ledger',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		source: text('source').$type<AiUsageSource>().notNull(),
		sessionId: text('session_id'),
		operation: text('operation').notNull().default('chat'),
		promptPreview: text('prompt_preview'),
		toolsUsed: jsonb('tools_used').$type<string[]>().notNull().default([]),
		rounds: integer('rounds').notNull().default(1),
		provider: text('provider').notNull().default('gemini'),
		model: text('model').notNull().default(''),
		inputTokens: integer('input_tokens').notNull().default(0),
		cachedTokens: integer('cached_tokens').notNull().default(0),
		outputTokens: integer('output_tokens').notNull().default(0),
		totalTokens: integer('total_tokens').notNull().default(0),
		creditsUsed: integer('credits_used').notNull().default(0),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('ai_usage_ledger_business_created_idx').on(table.businessId, table.createdAt),
		index('ai_usage_ledger_business_session_idx').on(table.businessId, table.sessionId, table.createdAt)
	]
);

export const aiPromptCaches = pgTable('ai_prompt_caches', {
	cacheKey: text('cache_key').primaryKey(),
	provider: text('provider').notNull().default('gemini'),
	model: text('model').notNull(),
	resourceName: text('resource_name').notNull(),
	expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date())
});
