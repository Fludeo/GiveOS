import type { ChatEvent, CreateChatEventInput } from './chat-event.entity';

export interface IChatEventRepository {
	create(input: CreateChatEventInput): Promise<ChatEvent>;
	listByBusiness(businessId: string, limit?: number): Promise<ChatEvent[]>;
	listByContact(
		businessId: string,
		customerPhone: string,
		channel?: string,
		limit?: number
	): Promise<ChatEvent[]>;
}
