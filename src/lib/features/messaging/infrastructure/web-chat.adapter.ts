import { getChatService } from '../application/chat.service';
import type { ChannelSessionInfo, ChatMessage, ChatMessageKey } from '../domain/chat.entity';
import type { ChatActorInfo } from '../domain/chat-event.entity';
import type { MessagingChannelPort } from '../domain/messaging-channel.port';
import { DrizzleChatRepository } from './drizzle-chat.repository';

/**
 * Adaptador nativo de Chat Web (`channel = 'web'`) sin proveedor externo.
 * Permite conversaciones anónimas o de prueba desde la propia web usando el mismo
 * flujo agnóstico de persistencia, SSE y Bot de IA que WhatsApp.
 */
export class WebChatAdapter implements MessagingChannelPort {
	readonly channelId = 'web' as const;
	private readonly chatRepository = new DrizzleChatRepository();

	async recordIncomingMessage(params: {
		businessId: string;
		sessionContactId: string;
		senderName: string;
		text: string;
		triggerBot?: boolean;
	}): Promise<ChatMessage> {
		const saved = await this.chatRepository.saveIncomingMessage({
			businessId: params.businessId,
			channel: 'web',
			customerPhone: params.sessionContactId,
			senderName: params.senderName,
			text: params.text,
			timestamp: Date.now()
		});

		const chatService = getChatService();
		chatService.broadcast(params.businessId, {
			type: 'whatsapp:message',
			businessId: params.businessId,
			channel: 'web',
			message: saved
		});

		if (params.triggerBot) {
			chatService.scheduleBotResponse({
				businessId: params.businessId,
				channel: 'web',
				customerPhone: params.sessionContactId,
				customerName: params.senderName
			});
		}

		return saved;
	}

	async sendMessage(
		businessId: string,
		toContact: string,
		text: string,
		isBot = false,
		actor?: ChatActorInfo
	): Promise<ChatMessage> {
		const saved = await this.chatRepository.saveOutgoingMessage({
			businessId,
			channel: 'web',
			toPhone: toContact,
			text,
			isBot,
			actorUserId: actor?.userId ?? null,
			actorName: actor?.name ?? null
		});

		getChatService().broadcast(businessId, {
			type: 'whatsapp:message',
			businessId,
			channel: 'web',
			message: saved
		});

		return saved;
	}

	async markSessionAsRead(
		businessId: string,
		contactId: string,
		messageIds?: string[]
	): Promise<boolean> {
		await this.chatRepository.markSessionAsRead(businessId, contactId, messageIds, 'web');
		getChatService().broadcast(businessId, {
			type: 'whatsapp:session_read',
			businessId,
			channel: 'web',
			phone: contactId
		});
		return true;
	}

	async markAsRead(
		businessId: string,
		_messageKey?: ChatMessageKey,
		messageId?: string
	): Promise<boolean> {
		if (messageId) {
			await this.chatRepository.markMessageAsRead(businessId, messageId);
		}
		return true;
	}

	async clearChatHistory(businessId: string, contactId: string): Promise<void> {
		await this.chatRepository.clearChatHistory(businessId, contactId, 'web');
		getChatService().broadcast(businessId, {
			type: 'whatsapp:message_cleared',
			businessId,
			channel: 'web',
			phone: contactId
		});
	}

	getSessionInfo(businessId: string): ChannelSessionInfo {
		return {
			businessId,
			channel: 'web',
			status: 'connected',
			phone: 'web-chat',
			pushName: 'Chat Web',
			qr: null,
			connectedAt: null,
			messages: []
		};
	}
}

const globalForWebChat = globalThis as unknown as {
	_webChatAdapter?: WebChatAdapter;
};

export function getWebChatAdapter(): WebChatAdapter {
	if (!globalForWebChat._webChatAdapter) {
		globalForWebChat._webChatAdapter = new WebChatAdapter();
	} else {
		Object.setPrototypeOf(globalForWebChat._webChatAdapter, WebChatAdapter.prototype);
	}
	return globalForWebChat._webChatAdapter;
}
