export interface AppDomainEvents {
	'order.unconfirmed_created': {
		businessId: string;
		orderNumber: string;
		customerName: string;
		totalAmount: number;
		customerPhone?: string;
	};
	'messaging.incoming_message': {
		businessId: string;
		customerPhone: string;
		senderName?: string | null;
		text: string;
		isBotPaused?: boolean;
		isHumanAttention?: boolean;
	};
	'messaging.custom_notification': {
		businessId: string;
		customerPhone: string;
		senderName?: string | null;
		topicId: string;
		topicName: string;
		priority: 'normal' | 'high';
		message: string;
	};
}

export interface DomainEventBus<TEvents = AppDomainEvents> {
	on<K extends keyof TEvents>(
		event: K,
		handler: (payload: TEvents[K]) => void | Promise<void>
	): () => void;
	emit<K extends keyof TEvents>(event: K, payload: TEvents[K]): Promise<void>;
}

export function createDomainEventBus<TEvents = AppDomainEvents>(): DomainEventBus<TEvents> {
	const listeners = new Map<keyof TEvents, Set<(payload: any) => void | Promise<void>>>();

	return {
		on(event, handler) {
			let set = listeners.get(event);
			if (!set) {
				set = new Set();
				listeners.set(event, set);
			}
			set.add(handler);
			return () => {
				set?.delete(handler);
			};
		},
		async emit(event, payload) {
			const set = listeners.get(event);
			if (!set || set.size === 0) return;
			const handlers = Array.from(set);
			const results = await Promise.allSettled(
				handlers.map((h) => Promise.resolve().then(() => h(payload)))
			);
			for (const res of results) {
				if (res.status === 'rejected') {
					console.warn(`[DomainEventBus] Error en listener de "${String(event)}":`, res.reason);
				}
			}
		}
	};
}
