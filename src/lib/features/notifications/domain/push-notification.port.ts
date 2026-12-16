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
}

export interface INotificationPort {
	notifyUnconfirmedOrder(params: UnconfirmedOrderNotificationInput): Promise<void>;
	notifyIncomingMessage(params: IncomingMessageNotificationInput): Promise<void>;
}
