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
	notifyCustomTopic(params: CustomTopicNotificationInput): Promise<void>;
}
