import { v7 as uuidv7 } from 'uuid';
import {
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import type { ChatAgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
import type { DraftPayload, DraftScope, DraftStatus } from '#lib/features/drafts/domain/draft.entity';
import type {
	ChatEventActorType,
	ChatEventMode,
	ChatEventPayload,
	ChatEventType
} from '#lib/features/messaging/domain/chat-event.entity';
import { user } from './auth';
import { businesses } from './businesses';

// ==========================================
// Domain Schema: Chat Sessions, Messages, Events, Drafts & Web Push
// ==========================================

export const chatSessions = pgTable(
	'chat_sessions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		channel: text('channel').notNull().default('whatsapp'),
		customerPhone: text('customer_phone').notNull(),
		customerName: text('customer_name').notNull().default(''),
		lastMessageText: text('last_message_text').notNull().default(''),
		lastMessageAt: timestamp('last_message_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		unreadCount: integer('unread_count').notNull().default(0),
		botPaused: boolean('bot_paused').notNull().default(false),
		botPausedAt: timestamp('bot_paused_at', { mode: 'date' }),
		botPausedUntil: timestamp('bot_paused_until', { mode: 'date' }),
		lastAlertTopicId: text('last_alert_topic_id'),
		lastAlertAt: timestamp('last_alert_at', { mode: 'date' }),
		lastAlertAcknowledgedAt: timestamp('last_alert_acknowledged_at', { mode: 'date' }),
		agentFlowState: jsonb('agent_flow_state').$type<ChatAgentFlowState | null>(),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('chat_sessions_business_idx').on(table.businessId),
		uniqueIndex('chat_sessions_business_phone_channel_idx').on(
			table.businessId,
			table.customerPhone,
			table.channel
		)
	]
);

export const chatMessages = pgTable(
	'chat_messages',
	{
		id: text('id').primaryKey(),
		sessionId: text('session_id')
			.notNull()
			.references(() => chatSessions.id, { onDelete: 'cascade' }),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		fromMe: boolean('from_me').notNull().default(false),
		isBot: boolean('is_bot').notNull().default(false),
		actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		senderName: text('sender_name').notNull().default(''),
		text: text('text').notNull(),
		isRead: boolean('is_read').notNull().default(false),
		rawKey: jsonb('raw_key'),
		timestamp: timestamp('timestamp', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('chat_messages_session_idx').on(table.sessionId),
		index('chat_messages_business_idx').on(table.businessId),
		index('chat_messages_timestamp_idx').on(table.timestamp)
	]
);

export const chatEvents = pgTable(
	'chat_events',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		sessionId: text('session_id')
			.notNull()
			.references(() => chatSessions.id, { onDelete: 'cascade' }),
		channel: text('channel').notNull().default('whatsapp'),
		customerPhone: text('customer_phone').notNull(),
		type: text('type').$type<ChatEventType>().notNull(),
		mode: text('mode').$type<ChatEventMode>(),
		actorType: text('actor_type').$type<ChatEventActorType>().notNull().default('system'),
		actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		actorName: text('actor_name'),
		messageId: text('message_id').references(() => chatMessages.id, { onDelete: 'set null' }),
		flowId: text('flow_id'),
		flowName: text('flow_name'),
		fromStateId: text('from_state_id'),
		fromStateName: text('from_state_name'),
		toStateId: text('to_state_id'),
		toStateName: text('to_state_name'),
		title: text('title').notNull(),
		summary: text('summary'),
		payload: jsonb('payload')
			.$type<ChatEventPayload>()
			.notNull()
			.$defaultFn(() => ({})),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('chat_events_business_created_idx').on(table.businessId, table.createdAt),
		index('chat_events_session_created_idx').on(table.sessionId, table.createdAt),
		index('chat_events_business_phone_idx').on(
			table.businessId,
			table.customerPhone,
			table.createdAt
		),
		index('chat_events_message_idx').on(table.messageId)
	]
);

export const drafts = pgTable(
	'drafts',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		sessionId: text('session_id'),
		chatSessionId: text('chat_session_id').references(() => chatSessions.id, {
			onDelete: 'set null'
		}),
		scope: text('scope').$type<DraftScope>().notNull().default('general'),
		title: text('title').notNull().default('Borrador activo'),
		status: text('status').$type<DraftStatus>().notNull().default('active'),
		payload: jsonb('payload')
			.$type<DraftPayload>()
			.notNull()
			.$defaultFn(() => ({ entries: [] })),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('drafts_business_idx').on(table.businessId),
		index('drafts_business_status_idx').on(table.businessId, table.status),
		index('drafts_chat_session_idx').on(table.chatSessionId),
		index('drafts_business_session_scope_status_idx').on(
			table.businessId,
			table.sessionId,
			table.scope,
			table.status
		)
	]
);

export const pushSubscriptions = pgTable(
	'push_subscriptions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		endpoint: text('endpoint').notNull(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		userAgent: text('user_agent').notNull().default(''),
		topicPreferences: jsonb('topic_preferences')
			.$type<Record<string, boolean>>()
			.notNull()
			.default({}),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('push_subscriptions_user_idx').on(table.userId),
		uniqueIndex('push_subscriptions_endpoint_unique').on(table.endpoint)
	]
);
