import * as webpush from 'web-push';
import { and, count, eq, inArray, sql } from 'drizzle-orm';
import { VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT } from '$app/env/private';
import { getDb } from '#lib/server/db/index';
import {
	businesses,
	chatSessions,
	orders,
	pushSubscriptions,
	userBusinesses
} from '#lib/server/db/schema';

export interface PushSubscriptionInput {
	endpoint: string;
	keys: {
		p256dh: string;
		auth: string;
	};
	userAgent?: string;
	notifyOrders?: boolean;
	notifyMessages?: boolean;
	notifyOnlyPausedMessages?: boolean;
	topicPreferences?: Record<string, boolean>;
}

export interface PushNotificationPayload {
	title: string;
	body: string;
	url: string;
	tag: string;
	badgeCount?: number;
	icon?: string;
	badge?: string;
}

export class PushNotificationService {
	private vapidInitialized = false;

	private getVapidConfig() {
		const publicKey = (VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY || '').trim();
		const privateKey = (VAPID_PRIVATE_KEY || process.env.VAPID_PRIVATE_KEY || '').trim();
		const subject = (VAPID_SUBJECT || process.env.VAPID_SUBJECT || 'mailto:hola@giveo.net').trim();
		return { publicKey, privateKey, subject };
	}

	isConfigured(): boolean {
		const { publicKey, privateKey } = this.getVapidConfig();
		return Boolean(publicKey && privateKey);
	}

	getPublicKey(): string | null {
		const { publicKey, privateKey } = this.getVapidConfig();
		if (!publicKey || !privateKey) return null;
		return publicKey;
	}

	private ensureVapidReady(): boolean {
		const { publicKey, privateKey, subject } = this.getVapidConfig();
		if (!publicKey || !privateKey) return false;
		if (!this.vapidInitialized) {
			webpush.setVapidDetails(subject, publicKey, privateKey);
			this.vapidInitialized = true;
		}
		return true;
	}

	async upsertSubscription(userId: string, input: PushSubscriptionInput) {
		const db = getDb();
		const now = new Date();
		const endpoint = input.endpoint.trim();

		const [existing] = await db
			.select()
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.endpoint, endpoint))
			.limit(1);

		if (existing) {
			const [updated] = await db
				.update(pushSubscriptions)
				.set({
					userId,
					p256dh: input.keys.p256dh,
					auth: input.keys.auth,
					userAgent: input.userAgent ?? existing.userAgent,
					...(input.notifyOrders !== undefined ? { notifyOrders: input.notifyOrders } : {}),
					...(input.notifyMessages !== undefined ? { notifyMessages: input.notifyMessages } : {}),
					...(input.notifyOnlyPausedMessages !== undefined
						? { notifyOnlyPausedMessages: input.notifyOnlyPausedMessages }
						: {}),
					...(input.topicPreferences !== undefined
						? { topicPreferences: input.topicPreferences }
						: {}),
					updatedAt: now
				})
				.where(eq(pushSubscriptions.id, existing.id))
				.returning();
			return updated;
		}

		const [created] = await db
			.insert(pushSubscriptions)
			.values({
				userId,
				endpoint,
				p256dh: input.keys.p256dh,
				auth: input.keys.auth,
				userAgent: input.userAgent ?? '',
				notifyOrders: input.notifyOrders ?? true,
				notifyMessages: input.notifyMessages ?? true,
				notifyOnlyPausedMessages: input.notifyOnlyPausedMessages ?? false,
				topicPreferences: input.topicPreferences ?? {},
				createdAt: now,
				updatedAt: now
			})
			.returning();

		return created;
	}

	async removeSubscription(userId: string, endpoint: string): Promise<void> {
		const db = getDb();
		await db
			.delete(pushSubscriptions)
			.where(
				and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint.trim()))
			);
	}

	async updatePreferences(
		userId: string,
		endpoint: string,
		prefs: {
			notifyOrders?: boolean;
			notifyMessages?: boolean;
			notifyOnlyPausedMessages?: boolean;
			topicPreferences?: Record<string, boolean>;
		}
	) {
		const db = getDb();
		const [updated] = await db
			.update(pushSubscriptions)
			.set({
				...(prefs.notifyOrders !== undefined ? { notifyOrders: prefs.notifyOrders } : {}),
				...(prefs.notifyMessages !== undefined ? { notifyMessages: prefs.notifyMessages } : {}),
				...(prefs.notifyOnlyPausedMessages !== undefined
					? { notifyOnlyPausedMessages: prefs.notifyOnlyPausedMessages }
					: {}),
				...(prefs.topicPreferences !== undefined
					? { topicPreferences: prefs.topicPreferences }
					: {}),
				updatedAt: new Date()
			})
			.where(
				and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint.trim()))
			)
			.returning();
		return updated ?? null;
	}

	async getDeviceStatus(userId: string, endpoint?: string | null) {
		const db = getDb();
		const userSubs = await db
			.select()
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.userId, userId));

		const match = endpoint
			? userSubs.find((s) => s.endpoint === endpoint.trim()) ?? null
			: null;

		const badgeCount = await this.getPendingBadgeCountForUser(userId);

		return {
			configured: this.isConfigured(),
			publicKey: this.getPublicKey(),
			subscribed: Boolean(match),
			notifyOrders: match?.notifyOrders ?? true,
			notifyMessages: match?.notifyMessages ?? true,
			notifyOnlyPausedMessages: match?.notifyOnlyPausedMessages ?? false,
			topicPreferences: (match?.topicPreferences as Record<string, boolean> | undefined) ?? {},
			deviceCount: userSubs.length,
			badgeCount
		};
	}

	async getPendingBadgeCountForUser(userId: string): Promise<number> {
		const db = getDb();
		const [memberships, userSubs] = await Promise.all([
			db
				.select({ businessId: userBusinesses.businessId })
				.from(userBusinesses)
				.where(eq(userBusinesses.userId, userId)),
			db
				.select({
					notifyOrders: pushSubscriptions.notifyOrders,
					notifyMessages: pushSubscriptions.notifyMessages
				})
				.from(pushSubscriptions)
				.where(eq(pushSubscriptions.userId, userId))
		]);

		const businessIds = memberships.map((m) => m.businessId);
		if (businessIds.length === 0) return 0;

		const wantsOrders = userSubs.length === 0 || userSubs.some((s) => s.notifyOrders);
		const wantsMessages = userSubs.length === 0 || userSubs.some((s) => s.notifyMessages);

		const [unconfirmedTotal, unreadTotal] = await Promise.all([
			wantsOrders
				? db
						.select({ total: count() })
						.from(orders)
						.where(and(inArray(orders.businessId, businessIds), eq(orders.status, 'unconfirmed')))
						.then((r) => Number(r[0]?.total ?? 0))
				: Promise.resolve(0),
			wantsMessages
				? db
						.select({
							total: sql<number>`coalesce(sum(${chatSessions.unreadCount}), 0)`
						})
						.from(chatSessions)
						.where(inArray(chatSessions.businessId, businessIds))
						.then((r) => Number(r[0]?.total ?? 0))
				: Promise.resolve(0)
		]);

		return unconfirmedTotal + unreadTotal;
	}

	private async deliverToSubscriptions(
		subs: Array<typeof pushSubscriptions.$inferSelect>,
		payload: PushNotificationPayload
	): Promise<{ sent: number; failed: number; removed: number }> {
		if (!this.ensureVapidReady() || subs.length === 0) {
			return { sent: 0, failed: 0, removed: 0 };
		}

		const db = getDb();
		const serialized = JSON.stringify({
			...payload,
			icon: payload.icon ?? '/icon-192.png',
			badge: payload.badge ?? '/icon-192.png'
		});

		let sent = 0;
		let failed = 0;
		let removed = 0;

		await Promise.all(
			subs.map(async (sub) => {
				try {
					await webpush.sendNotification(
						{
							endpoint: sub.endpoint,
							keys: {
								p256dh: sub.p256dh,
								auth: sub.auth
							}
						},
						serialized,
						{ TTL: 60 * 60 * 12 }
					);
					sent += 1;
				} catch (err: unknown) {
					const statusCode = (err as { statusCode?: number })?.statusCode;
					if (statusCode === 404 || statusCode === 410) {
						await db
							.delete(pushSubscriptions)
							.where(eq(pushSubscriptions.id, sub.id))
							.catch(() => {});
						removed += 1;
					} else {
						failed += 1;
						console.error('[PushNotificationService] Error enviando push:', statusCode ?? err);
					}
				}
			})
		);

		return { sent, failed, removed };
	}

	private async notifyBusinessMembers(
		businessId: string,
		category: 'orders' | 'messages',
		buildPayload: (businessName: string, userHasMultipleBusinesses: boolean, badgeCount: number) => PushNotificationPayload,
		options?: { isUrgentMessage?: boolean; topicId?: string }
	): Promise<void> {
		if (!this.ensureVapidReady()) return;

		try {
			const db = getDb();
			const [biz] = await db
				.select({ id: businesses.id, name: businesses.name })
				.from(businesses)
				.where(eq(businesses.id, businessId))
				.limit(1);

			if (!biz) return;

			const members = await db
				.select({ userId: userBusinesses.userId })
				.from(userBusinesses)
				.where(eq(userBusinesses.businessId, businessId));

			const userIds = [...new Set(members.map((m) => m.userId))];
			if (userIds.length === 0) return;

			const conditions = [
				inArray(pushSubscriptions.userId, userIds),
				category === 'orders'
					? eq(pushSubscriptions.notifyOrders, true)
					: eq(pushSubscriptions.notifyMessages, true)
			];
			if (category === 'messages' && !options?.isUrgentMessage && !options?.topicId) {
				conditions.push(eq(pushSubscriptions.notifyOnlyPausedMessages, false));
			}

			const rawSubs = await db
				.select()
				.from(pushSubscriptions)
				.where(and(...conditions));

			const subs = options?.topicId
				? rawSubs.filter((s) => {
						const prefs = s.topicPreferences as Record<string, boolean> | null | undefined;
						return prefs?.[options.topicId!] !== false;
					})
				: rawSubs;

			if (subs.length === 0) return;

			// Agrupar suscripciones por usuario para personalizar badgeCount y título
			const subsByUser = new Map<string, Array<typeof pushSubscriptions.$inferSelect>>();
			for (const sub of subs) {
				const list = subsByUser.get(sub.userId) ?? [];
				list.push(sub);
				subsByUser.set(sub.userId, list);
			}

			await Promise.all(
				Array.from(subsByUser.entries()).map(async ([userId, userSubs]) => {
					const [membershipCountRow, badgeCount] = await Promise.all([
						db
							.select({ total: count() })
							.from(userBusinesses)
							.where(eq(userBusinesses.userId, userId)),
						this.getPendingBadgeCountForUser(userId)
					]);

					const hasMultiple = Number(membershipCountRow[0]?.total ?? 0) > 1;
					const payload = buildPayload(biz.name, hasMultiple, badgeCount);
					await this.deliverToSubscriptions(userSubs, payload);
				})
			);
		} catch (err) {
			console.error('[PushNotificationService] Error en notifyBusinessMembers:', err);
		}
	}

	async notifyUnconfirmedOrder(params: {
		businessId: string;
		orderNumber: string;
		customerName: string;
		totalAmount: number;
		currencySymbol?: string;
		customerPhone?: string;
	}): Promise<void> {
		const currency = params.currencySymbol || '$';
		const formattedTotal = new Intl.NumberFormat('es-AR', {
			maximumFractionDigits: 2
		}).format(params.totalAmount);
		const phone = params.customerPhone?.trim();
		const targetUrl = phone
			? `/messages?business=${encodeURIComponent(params.businessId)}&chat=${encodeURIComponent(phone)}`
			: `/orders?business=${encodeURIComponent(params.businessId)}`;

		await this.notifyBusinessMembers(params.businessId, 'orders', (bizName, hasMultiple, badgeCount) => ({
			title: hasMultiple
				? `Nueva orden por confirmar · ${bizName}`
				: 'Nueva orden por confirmar',
			body: `${params.orderNumber} · ${params.customerName} (${currency}${formattedTotal})`,
			url: targetUrl,
			tag: `order-${params.businessId}-${params.orderNumber}`,
			badgeCount
		}));
	}

	async notifyIncomingMessage(params: {
		businessId: string;
		customerPhone: string;
		senderName?: string | null;
		text: string;
		isBotPaused?: boolean;
		isHumanAttention?: boolean;
	}): Promise<void> {
		const who = params.senderName?.trim() || params.customerPhone;
		const preview = params.text.trim().slice(0, 120) || 'Nuevo mensaje';
		const isUrgent = Boolean(params.isBotPaused || params.isHumanAttention);
		await this.notifyBusinessMembers(
			params.businessId,
			'messages',
			(bizName, hasMultiple, badgeCount) => {
				let baseTitle = hasMultiple ? `${who} · ${bizName}` : `Mensaje de ${who}`;
				if (params.isHumanAttention) {
					baseTitle = hasMultiple
						? `Atención humana · ${who} · ${bizName}`
						: `Atención humana · ${who}`;
				} else if (params.isBotPaused) {
					baseTitle = hasMultiple
						? `Bot pausado · ${who} · ${bizName}`
						: `Bot pausado · ${who}`;
				}
				return {
					title: baseTitle,
					body: preview,
					url: `/messages?business=${encodeURIComponent(params.businessId)}&chat=${encodeURIComponent(params.customerPhone)}`,
					tag: `msg-${params.businessId}-${params.customerPhone}`,
					badgeCount
				};
			},
			{ isUrgentMessage: isUrgent }
		);
	}

	async notifyCustomTopic(params: {
		businessId: string;
		customerPhone: string;
		senderName?: string | null;
		topicId: string;
		topicName: string;
		priority: 'normal' | 'high';
		message: string;
	}): Promise<void> {
		const who = params.senderName?.trim() || params.customerPhone;
		const preview = params.message.trim().slice(0, 140) || params.topicName;
		await this.notifyBusinessMembers(
			params.businessId,
			'messages',
			(bizName, hasMultiple, badgeCount) => ({
				title: hasMultiple
					? `${params.topicName} · ${who} · ${bizName}`
					: `${params.topicName} · ${who}`,
				body: preview,
				url: `/messages?business=${encodeURIComponent(params.businessId)}&chat=${encodeURIComponent(params.customerPhone)}`,
				tag: `topic-${params.businessId}-${params.topicId}-${params.customerPhone}`,
				badgeCount
			}),
			{ isUrgentMessage: true, topicId: params.topicId }
		);
	}

	async sendTestNotification(userId: string, businessId?: string | null) {
		if (!this.ensureVapidReady()) {
			throw new Error('Las claves VAPID no están configuradas en el servidor.');
		}

		const db = getDb();
		const subs = await db
			.select()
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.userId, userId));

		if (subs.length === 0) {
			throw new Error('No tenés ningún dispositivo suscrito a notificaciones.');
		}

		const badgeCount = await this.getPendingBadgeCountForUser(userId);
		return this.deliverToSubscriptions(subs, {
			title: '¡Notificaciones activas en GiveOS!',
			body: 'Vas a recibir alertas cuando entren órdenes por confirmar o mensajes de clientes.',
			url: businessId ? `/orders?business=${encodeURIComponent(businessId)}` : '/orders',
			tag: `giveos-test-${userId}`,
			badgeCount
		});
	}
}

const globalForPush = globalThis as unknown as {
	_pushNotificationService?: PushNotificationService;
};

export function getPushNotificationService(): PushNotificationService {
	if (!globalForPush._pushNotificationService) {
		globalForPush._pushNotificationService = new PushNotificationService();
	}
	return globalForPush._pushNotificationService;
}
