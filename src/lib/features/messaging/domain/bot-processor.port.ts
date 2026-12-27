import type { MessagingChannelId } from './chat.entity';

export interface BotProcessorMessageInput {
	businessId: string;
	channel?: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	messageText: string;
	chatHistory: Array<{
		role: 'user' | 'assistant';
		text: string;
		timestamp?: number | string | Date;
	}>;
	customSystemPrompt?: string;
	providerOverride?: 'gemini' | 'ollama';
	incomingMedia?: {
		imageCount: number;
		audioCount: number;
		videoCount?: number;
	};
	triggerMessageId?: string | null;
}

export interface BotCreatedOrderSummary {
	orderId: string;
	orderNumber: string;
	totalAmount: number;
	[key: string]: unknown;
}

export interface BotProcessorOutput {
	replyText: string;
	provider?: string;
	model?: string;
	orderCreated?: BotCreatedOrderSummary;
}

export interface BotPaymentProofInput {
	businessId: string;
	channel: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	messageText?: string;
	paymentNotes?: string;
	triggerMessageId?: string | null;
}

export interface BotPaymentProofOutput {
	replyText: string;
	orderCreated?: BotCreatedOrderSummary;
}

export interface IBotProcessorPort {
	processMessage(input: BotProcessorMessageInput): Promise<BotProcessorOutput>;
	finalizeDraftOnPaymentProof(params: BotPaymentProofInput): Promise<BotPaymentProofOutput>;
}
