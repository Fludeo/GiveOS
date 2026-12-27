import { and, desc, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { AppDb } from '#lib/server/db/index';
import { chatEvents } from '#lib/server/db/schema';
import { contactsMatch } from '../domain/chat.entity';
import type { ChatEvent, CreateChatEventInput } from '../domain/chat-event.entity';
import type { IChatEventRepository } from '../domain/chat-event.repository';

type ChatEventRow = typeof chatEvents.$inferSelect;

function mapRowToChatEvent(row: ChatEventRow): ChatEvent {
	return {
		id: row.id,
		businessId: row.businessId,
		sessionId: row.sessionId,
		channel: row.channel,
		customerPhone: row.customerPhone,
		type: row.type,
		mode: row.mode ?? null,
		actorType: row.actorType,
		actorUserId: row.actorUserId ?? null,
		actorName: row.actorName ?? null,
		messageId: row.messageId ?? null,
		flowId: row.flowId ?? null,
		flowName: row.flowName ?? null,
		fromStateId: row.fromStateId ?? null,
		fromStateName: row.fromStateName ?? null,
		toStateId: row.toStateId ?? null,
		toStateName: row.toStateName ?? null,
		title: row.title,
		summary: row.summary ?? null,
		payload: (row.payload ?? {}) as ChatEvent['payload'],
		createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt)
	};
}

export class DrizzleChatEventRepository implements IChatEventRepository {
	constructor(private readonly db: AppDb) {}

	async create(input: CreateChatEventInput): Promise<ChatEvent> {
		const id = uuidv7();
		const createdAt = input.createdAt ?? new Date();
		const [row] = await this.db
			.insert(chatEvents)
			.values({
				id,
				businessId: input.businessId,
				sessionId: input.sessionId,
				channel: input.channel || 'whatsapp',
				customerPhone: input.customerPhone,
				type: input.type,
				mode: input.mode ?? null,
				actorType: input.actorType ?? 'system',
				actorUserId: input.actorUserId ?? null,
				actorName: input.actorName ?? null,
				messageId: input.messageId ?? null,
				flowId: input.flowId ?? null,
				flowName: input.flowName ?? null,
				fromStateId: input.fromStateId ?? null,
				fromStateName: input.fromStateName ?? null,
				toStateId: input.toStateId ?? null,
				toStateName: input.toStateName ?? null,
				title: input.title,
				summary: input.summary ?? null,
				payload: input.payload ?? {},
				createdAt
			})
			.returning();

		return mapRowToChatEvent(row);
	}

	async listByBusiness(businessId: string, limit = 400): Promise<ChatEvent[]> {
		const rows = await this.db
			.select()
			.from(chatEvents)
			.where(eq(chatEvents.businessId, businessId))
			.orderBy(desc(chatEvents.createdAt))
			.limit(limit);

		return rows.map(mapRowToChatEvent);
	}

	async listByContact(
		businessId: string,
		customerPhone: string,
		channel?: string,
		limit = 200
	): Promise<ChatEvent[]> {
		const conditions = [eq(chatEvents.businessId, businessId)];
		if (channel) {
			conditions.push(eq(chatEvents.channel, channel));
		}

		const rows = await this.db
			.select()
			.from(chatEvents)
			.where(and(...conditions))
			.orderBy(desc(chatEvents.createdAt))
			.limit(Math.max(limit * 3, 600));

		const matched: ChatEvent[] = [];
		for (const row of rows) {
			if (!contactsMatch(row.customerPhone, customerPhone)) continue;
			matched.push(mapRowToChatEvent(row));
			if (matched.length >= limit) break;
		}
		return matched;
	}
}
