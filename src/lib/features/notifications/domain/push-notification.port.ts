export interface UnconfirmedOrderNotificationInput {
	businessId: string;
	orderNumber: string;
	customerName: string;
	totalAmount: number;
	currencySymbol?: string;
	customerPhone?: string;
}

export interface IncomingMessageNotificationInput {
	businessId: string;
	customerPhone: string;
	senderName?: string | null;
	text: string;
	isBotPaused?: boolean;
	isHumanAttention?: boolean;
}

export interface CustomTopicNotificationInput {
	businessId: string;
	customerPhone: string;
	senderName?: string | null;
	topicId: string;
	topicName: string;
	priority: 'normal' | 'high';
	message: string;
}

export interface INotificationPort {
	notifyUnconfirmedOrder(params: UnconfirmedOrderNotificationInput): Promise<void>;
	notifyIncomingMessage(params: IncomingMessageNotificationInput): Promise<void>;
	notifyCustomTopic(params: CustomTopicNotificationInput): Promise<void>;
}
