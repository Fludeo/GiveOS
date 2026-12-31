import type {
	NotificationTopicColor,
	NotificationTopicPriority
} from '#lib/features/notifications/domain/notification-topic.entity';
import type { OrderItemConfiguration } from '#lib/features/orders/domain/product-options.entity';
import type { ChatEvent } from './chat-event.entity';

export type MessagingChannelId = 'whatsapp' | 'telegram' | 'instagram' | 'web' | (string & {});

export type ChannelSessionStatus = 'disconnected' | 'connecting' | 'scanning_qr' | 'connected';

export type ChatMessageAttachmentType = 'image' | 'audio' | 'video' | 'document' | 'sticker';

export interface ChatMessageAttachment {
	type: ChatMessageAttachmentType;
	url: string;
	mimeType?: string | null;
	filename?: string | null;
}

export interface ChatMessageKey {
	remoteJid?: string | null;
	id?: string | null;
	fromMe?: boolean | null;
	participant?: string | null;
	attachments?: ChatMessageAttachment[];
	isAudioTranscript?: boolean;
	[key: string]: unknown;
}

export interface ChatMessage {
	id: string;
	businessId: string;
	channel: MessagingChannelId;
	from: string;
	senderName: string;
	text: string;
	fromMe: boolean;
	isBot?: boolean;
	actorUserId?: string | null;
	timestamp: number;
	isRead: boolean;
	key?: ChatMessageKey;
}

export interface ChannelSessionInfo {
	businessId: string;
	channel: MessagingChannelId;
	status: ChannelSessionStatus;
	phone: string | null;
	pushName: string | null;
	qr: string | null;
	connectedAt: string | null;
	messages: ChatMessage[];
}

export interface ChatOrderDraftItem {
	salesProductId: string;
	productName: string;
	unitPrice: number;
	quantity: number;
	fulfillmentType?: 'preorder' | 'immediate';
	notes?: string | null;
	configuration?: OrderItemConfiguration | null;
	missingOptions?: string[];
	pendingOptionalOptions?: string[];
	customPriceLocked?: boolean;
}

export interface ChatOrderDraftSummary {
	draftId: string;
	sessionId: string;
	phone: string;
	channel: MessagingChannelId;
	customerName: string;
	deliveryDate: string;
	notes: string;
	items: ChatOrderDraftItem[];
	estimatedTotal: number;
	missingFields: string[];
	readyForPayment: boolean;
	updatedAt: string;
}

export interface ChatFlowManualInputField {
	key: string;
	label: string;
	placeholder?: string;
	required?: boolean;
	applyToDraftUnitPrice?: boolean;
}

export interface ChatFlowManualTransition {
	id: string;
	label: string;
	targetType: 'state' | 'flow';
	targetId: string;
	targetName: string;
	autoRespond: boolean;
	requireConfirmation?: boolean;
	hasReplyMessage?: boolean;
	inputFields?: ChatFlowManualInputField[];
	actions?: Array<{ id: string; type: string; enabled?: boolean }>;
}

export interface ChatFlowTraceEvent {
	at: string;
	kind: 'reset' | 'transition' | 'on_message';
	mode?: 'ai' | 'deterministic' | 'manual' | 'system';
	fromStateId?: string;
	fromStateName?: string;
	toStateId: string;
	toStateName: string;
	toFlowName?: string;
	trigger?: string;
	actions?: string[];
}

export interface ChatFlowStateSummary {
	phone: string;
	channel: MessagingChannelId;
	flowId: string;
	flowName: string;
	stateId: string;
	stateName: string;
	updatedAt?: string;
	manualTransitions?: ChatFlowManualTransition[];
	trace?: ChatFlowTraceEvent[];
}

export type RealtimeChatEvent =
	| {
			type: 'chat:message' | 'whatsapp:message';
			businessId: string;
			channel?: MessagingChannelId;
			message: ChatMessage;
	  }
	| {
			type: 'chat:session_read' | 'whatsapp:session_read';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
	  }
	| {
			type: 'chat:message_cleared' | 'whatsapp:message_cleared';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
	  }
	| {
			type: 'chat:unconfirmed_order_created' | 'whatsapp:unconfirmed_order_created';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			order: any;
	  }
	| {
			type: 'whatsapp:status';
			businessId: string;
			status: ChannelSessionStatus;
			phone?: string | null;
			pushName?: string | null;
	  }
	| {
			type: 'whatsapp:draft_updated';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			draft: ChatOrderDraftSummary | null;
	  }
	| {
			type: 'whatsapp:bot_pause_changed';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			botPaused: boolean;
			botPausedAt?: string | null;
			botPausedUntil?: string | null;
	  }
	| {
			type: 'whatsapp:flow_state_updated';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			flowState: ChatFlowStateSummary | null;
	  }
	| {
			type: 'whatsapp:custom_notification';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			senderName?: string;
			topicId: string;
			topicName: string;
			topicColor: NotificationTopicColor;
			priority: NotificationTopicPriority;
			message: string;
	  }
	| {
			type: 'whatsapp:alert_updated';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			topicId: string | null;
			alertAt?: string | null;
			acknowledgedAt?: string | null;
	  }
	| {
			type: 'whatsapp:order_resolved';
			businessId: string;
			orderId: string;
			status: 'pending' | 'cancelled' | 'completed';
			paidAmount?: number;
			paymentStatus?: 'pending' | 'partially_paid' | 'paid';
			phone?: string | null;
	  }
	| {
			type: 'whatsapp:unconfirmed_count';
			businessId: string;
			count: number;
			businessCount?: number;
	  }
	| {
			type: 'whatsapp:contact_updated';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			name: string;
			customerId?: string | null;
			customerCode?: string | null;
	  }
	| {
			type: 'chat:event_created';
			businessId: string;
			channel?: MessagingChannelId;
			phone: string;
			event: ChatEvent;
	  };

/**
 * Normaliza y compara dos números de teléfono o identificadores de contacto para determinar si corresponden al mismo contacto.
 * Maneja diferencias de formato (+, espacios, guiones), prefijos móviles como el '9' de Argentina (+549 vs +54),
 * y coincidencia por sufijo / últimos 8 a 10 dígitos significativos, o igualdad exacta para identificadores alfanuméricos.
 */
export function contactsMatch(c1?: string | null, c2?: string | null): boolean {
	if (!c1 || !c2) return false;
	const t1 = c1.trim();
	const t2 = c2.trim();
	if (!t1 || !t2) return false;
	if (t1 === t2) return true;

	const d1 = t1.replace(/\D/g, '');
	const d2 = t2.replace(/\D/g, '');
	if (!d1 || !d2) return false;
	if (d1 === d2) return true;
	if (d1.endsWith(d2) || d2.endsWith(d1)) return true;

	// Comparar últimos dígitos significativos para abonados de telefonía móvil
	if (d1.length >= 8 && d2.length >= 8) {
		const compareLen = Math.min(10, Math.min(d1.length, d2.length));
		if (d1.slice(-compareLen) === d2.slice(-compareLen)) {
			return true;
		}
	}

	return false;
}
