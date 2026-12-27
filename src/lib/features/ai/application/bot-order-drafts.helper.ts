import { and, desc, eq } from 'drizzle-orm';
import type { AppDb } from '#lib/server/db/index';
import { businesses, drafts, orderItems, orders } from '#lib/server/db/schema';
import type { DraftService } from '#lib/features/drafts/application/draft.service';
import type { OrderService } from '#lib/features/orders/application/order.service';
import type { CustomerService } from '#lib/features/customers/application/customer.service';
import type { ChatService } from '#lib/features/messaging/application/chat.service';
import type { ChatActorInfo } from '#lib/features/messaging/domain/chat-event.entity';
import type {
	ChatOrderDraftItem,
	ChatOrderDraftSummary,
	MessagingChannelId
} from '#lib/features/messaging/domain/chat.entity';
import { normalizeBotMarkdown } from '../domain/bot-message-formatter';

export const DRAFT_EXPIRE_MS = 24 * 60 * 60 * 1000; // 24 horas: caduca automáticamente
export const DRAFT_STALE_PROMPT_MS = 4 * 60 * 60 * 1000; // 4 horas: pregunta si desea retomar

export interface BotDraftHelperDeps {
	getDb: () => AppDb;
	getDraftService: () => DraftService;
	getOrderService: () => OrderService;
	getCustomerService?: () => CustomerService;
	getChatService: () => ChatService;
}

export function getBotDraftSessionId(channel: MessagingChannelId, customerPhone: string): string {
	return `bot:${channel}:${customerPhone.trim()}`;
}

export function parseBotDraftSessionId(sessionId?: string | null): {
	channel: MessagingChannelId;
	phone: string;
} | null {
	if (!sessionId || !sessionId.startsWith('bot:')) return null;
	const rest = sessionId.slice(4);
	const sepIdx = rest.indexOf(':');
	if (sepIdx <= 0) return null;
	return {
		channel: rest.slice(0, sepIdx) as MessagingChannelId,
		phone: rest.slice(sepIdx + 1)
	};
}

export function buildBotDraftSummaryFromRecord(
	draft: {
		id: string;
		sessionId?: string | null;
		payload: { entries: Array<{ entityType: string; data: Record<string, any> }> };
		updatedAt: Date;
	},
	fallbackChannel: MessagingChannelId = 'whatsapp',
	fallbackPhone = ''
): ChatOrderDraftSummary | null {
	const orderEntry = draft.payload?.entries?.find((e) => e.entityType === 'order');
	if (!orderEntry) return null;

	const parsedSession = parseBotDraftSessionId(draft.sessionId);
	const channel = parsedSession?.channel || fallbackChannel;
	const phone = parsedSession?.phone || fallbackPhone;
	const data = orderEntry.data || {};
	const items: ChatOrderDraftItem[] = Array.isArray(data.lines)
		? data.lines.map((l: any) => ({
				salesProductId: String(l.salesProductId || ''),
				productName: String(l.productName || l.productRef || l.name || 'Producto'),
				unitPrice: Number(l.unitPrice) || 0,
				quantity: Number(l.quantity) || 1,
				fulfillmentType: l.fulfillmentType === 'immediate' ? 'immediate' : 'preorder',
				notes: typeof l.notes === 'string' && l.notes.trim() ? l.notes.trim() : null,
				configuration: l.configuration ?? null,
				...(Array.isArray(l.missingOptions) && l.missingOptions.length > 0
					? { missingOptions: l.missingOptions.map(String) }
					: {}),
				...(Array.isArray(l.pendingOptionalOptions) && l.pendingOptionalOptions.length > 0
					? { pendingOptionalOptions: l.pendingOptionalOptions.map(String) }
					: {}),
				...(l.customPriceLocked === true ? { customPriceLocked: true } : {})
			}))
		: [];

	const estimatedTotal = items.reduce((acc, l) => acc + l.unitPrice * l.quantity, 0);
	const missingFields: string[] = [];
	if (items.length === 0) missingFields.push('productos y cantidades');
	for (const item of items) {
		if (Array.isArray(item.missingOptions) && item.missingOptions.length > 0) {
			missingFields.push(`${item.productName}: elegir ${item.missingOptions.join(', ')}`);
		}
		if (Array.isArray(item.pendingOptionalOptions) && item.pendingOptionalOptions.length > 0) {
			missingFields.push(
				`${item.productName}: mencionar y consultar opción opcional ${item.pendingOptionalOptions.join(', ')} (o confirmar si no desea)`
			);
		}
	}
	if (!data.deliveryDate) missingFields.push('fecha y horario de entrega/retiro');
	if (!data.customerName) missingFields.push('nombre completo del cliente');

	return {
		draftId: draft.id,
		sessionId: draft.sessionId || getBotDraftSessionId(channel, phone),
		phone,
		channel,
		customerName: String(data.customerName || ''),
		deliveryDate: String(data.deliveryDate || ''),
		notes: String(data.notes || ''),
		items,
		estimatedTotal,
		missingFields,
		readyForPayment: missingFields.length === 0,
		updatedAt:
			draft.updatedAt instanceof Date ? draft.updatedAt.toISOString() : new Date().toISOString()
	};
}

export async function listActiveBotOrderDrafts(
	deps: Pick<BotDraftHelperDeps, 'getDb'>,
	businessId: string
): Promise<ChatOrderDraftSummary[]> {
	const db = deps.getDb();
	const activeDrafts = await db.query.drafts.findMany({
		where: and(eq(drafts.businessId, businessId), eq(drafts.status, 'active')),
		orderBy: [desc(drafts.updatedAt)]
	});

	const results: ChatOrderDraftSummary[] = [];
	for (const d of activeDrafts) {
		if (!d.sessionId?.startsWith('bot:')) continue;
		const summary = buildBotDraftSummaryFromRecord(d as any);
		if (summary && summary.phone) {
			results.push(summary);
		}
	}
	return results;
}

export async function getFreshActiveBotDraft(
	deps: Pick<BotDraftHelperDeps, 'getDb'>,
	businessId: string,
	sessionId: string
): Promise<{ draft: any | null; isStale: boolean; ageHours: number }> {
	const db = deps.getDb();
	const active = await db.query.drafts.findFirst({
		where: and(
			eq(drafts.businessId, businessId),
			eq(drafts.sessionId, sessionId),
			eq(drafts.status, 'active')
		),
		orderBy: [desc(drafts.updatedAt)]
	});
	if (!active) return { draft: null, isStale: false, ageHours: 0 };

	const ageMs = Date.now() - (active.updatedAt instanceof Date ? active.updatedAt.getTime() : 0);

	return {
		draft: active,
		isStale: ageMs >= DRAFT_STALE_PROMPT_MS,
		ageHours: Math.max(1, Math.round(ageMs / (60 * 60 * 1000)))
	};
}

export async function updateBotOrderDraft(
	deps: Pick<BotDraftHelperDeps, 'getDraftService' | 'getChatService'>,
	params: {
		businessId: string;
		draftId?: string | null;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
		deliveryDate?: string;
		notes?: string;
		items?: ChatOrderDraftItem[];
	}
): Promise<ChatOrderDraftSummary> {
	const channel = params.channel || 'whatsapp';
	const sessionId = getBotDraftSessionId(channel, params.customerPhone);
	const draftService = deps.getDraftService();

	const currentSummary = params.draftId
		? (await draftService.getDraftById(params.draftId, params.businessId)) ||
			(await draftService.getOrCreateActiveDraft(
				params.businessId,
				sessionId,
				`Pedido ${channel.toUpperCase()} ${params.customerPhone}`
			))
		: await draftService.getOrCreateActiveDraft(
				params.businessId,
				sessionId,
				`Pedido ${channel.toUpperCase()} ${params.customerPhone}`
			);

	const existingEntry = currentSummary.draft.payload.entries.find((e) => e.entityType === 'order');
	const prevData = existingEntry?.data || {};

	const mergedData = {
		customerName:
			typeof params.customerName === 'string' ? params.customerName : prevData.customerName || '',
		deliveryDate:
			typeof params.deliveryDate === 'string' ? params.deliveryDate : prevData.deliveryDate || '',
		notes: typeof params.notes === 'string' ? params.notes : prevData.notes || '',
		lines: Array.isArray(params.items)
			? params.items
					.filter((i) => i.salesProductId && i.quantity > 0)
					.map((i) => ({
						salesProductId: i.salesProductId,
						productName: i.productName || 'Producto',
						unitPrice: Number(i.unitPrice) || 0,
						quantity: Number(i.quantity) || 1,
						fulfillmentType: 'preorder' as const,
						notes: typeof i.notes === 'string' && i.notes.trim() ? i.notes.trim() : null,
						configuration: i.configuration ?? null,
						...(Array.isArray(i.missingOptions) && i.missingOptions.length > 0
							? { missingOptions: i.missingOptions }
							: {}),
						...(Array.isArray(i.pendingOptionalOptions) && i.pendingOptionalOptions.length > 0
							? { pendingOptionalOptions: i.pendingOptionalOptions }
							: {})
					}))
			: Array.isArray(prevData.lines)
				? prevData.lines
				: []
	};

	const updated = await draftService.upsertEntry({
		businessId: params.businessId,
		draftId: currentSummary.draft.id,
		sessionId,
		entryId: 'order-1',
		entityType: 'order',
		action: 'create',
		data: mergedData,
		merge: false
	});

	const summary = buildBotDraftSummaryFromRecord(
		updated.summary.draft as any,
		channel,
		params.customerPhone
	)!;

	deps.getChatService().broadcast(params.businessId, {
		type: 'whatsapp:draft_updated',
		businessId: params.businessId,
		channel,
		phone: params.customerPhone,
		draft: summary
	});

	return summary;
}

export async function discardBotOrderDraft(
	deps: Pick<BotDraftHelperDeps, 'getDb' | 'getChatService'>,
	params: {
		businessId: string;
		draftId?: string | null;
		channel?: MessagingChannelId;
		customerPhone: string;
		pauseBot?: boolean;
		actor?: ChatActorInfo;
		reason?: string;
		triggerMessageId?: string | null;
	}
): Promise<void> {
	const db = deps.getDb();
	const channel = params.channel || 'whatsapp';
	const sessionId = getBotDraftSessionId(channel, params.customerPhone);

	if (params.draftId) {
		await db
			.update(drafts)
			.set({ status: 'discarded', updatedAt: new Date() })
			.where(and(eq(drafts.id, params.draftId), eq(drafts.businessId, params.businessId)));
	} else {
		await db
			.update(drafts)
			.set({ status: 'discarded', updatedAt: new Date() })
			.where(
				and(
					eq(drafts.businessId, params.businessId),
					eq(drafts.sessionId, sessionId),
					eq(drafts.status, 'active')
				)
			);
	}

	const chatService = deps.getChatService();
	chatService.broadcast(params.businessId, {
		type: 'whatsapp:draft_updated',
		businessId: params.businessId,
		channel,
		phone: params.customerPhone,
		draft: null
	});

	await chatService.recordChatEvent?.({
		businessId: params.businessId,
		channel,
		customerPhone: params.customerPhone,
		type: 'draft_discarded',
		mode: params.actor?.type === 'user' ? 'manual' : 'system',
		actorType: params.actor?.type ?? 'system',
		actorUserId: params.actor?.userId ?? null,
		actorName: params.actor?.name ?? null,
		messageId: params.triggerMessageId ?? null,
		title: 'Borrador descartado',
		summary: params.reason ?? null,
		payload: params.reason ? { reason: params.reason } : {}
	});

	if (params.pauseBot !== false) {
		await chatService.setSessionBotPaused(params.businessId, params.customerPhone, true, channel, {
			mode: 'end_of_day',
			...(params.actor ? { actor: params.actor } : {})
		});
	}
}

export async function finalizeBotDraftOnPaymentProof(
	deps: BotDraftHelperDeps,
	params: {
		businessId: string;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
		paymentNotes?: string;
		orderStatus?: 'pending' | 'unconfirmed';
		paidAmount?: number;
		actor?: ChatActorInfo;
		triggerMessageId?: string | null;
		broadcastOrder?: boolean;
	}
): Promise<{
	orderCreated?: {
		orderId: string;
		orderNumber: string;
		totalAmount: number;
		status?: string;
		paidAmount?: number;
		alreadyBroadcasted?: boolean;
	};
	replyText: string;
	fromDraft: boolean;
}> {
	const channel = params.channel || 'whatsapp';
	const channelLabel = channel.toUpperCase();
	const sessionId = getBotDraftSessionId(channel, params.customerPhone);
	const draftService = deps.getDraftService();
	const orderService = deps.getOrderService();
	const db = deps.getDb();

	const summary = await draftService.getOrCreateActiveDraft(
		params.businessId,
		sessionId,
		`Pedido ${channelLabel} ${params.customerPhone}`
	);

	const orderEntry = summary.draft.payload.entries.find((e) => e.entityType === 'order');
	const draftData = orderEntry?.data || {};
	const draftLines: Array<{
		salesProductId: string;
		quantity: number;
		unitPrice?: number;
		fulfillmentType?: 'preorder' | 'immediate';
		notes?: string | null;
		configuration?: any;
	}> = Array.isArray(draftData.lines) ? draftData.lines : [];

	if (draftLines.length === 0) {
		const name = params.customerName || 'cliente';
		return {
			fromDraft: false,
			replyText: `¡Muchas gracias ${name}! ✨ Recibimos tu aviso de pago. Un encargado del negocio está verificando la transferencia en la cuenta para confirmar tu pedido a la brevedad.`
		};
	}

	const missingOptionEntries = draftLines
		.filter((l: any) => Array.isArray(l.missingOptions) && l.missingOptions.length > 0)
		.map((l: any) => `${l.productName || 'Producto'}: ${l.missingOptions.join(', ')}`);
	if (missingOptionEntries.length > 0) {
		return {
			fromDraft: false,
			replyText: `Antes de confirmar tu pedido, necesito que completes las opciones requeridas pendientes (${missingOptionEntries.join(' · ')}). ¿Cuál elegís?`
		};
	}

	let parsedDeliveryDate: Date | undefined = undefined;
	if (draftData.deliveryDate) {
		const candidate = new Date(draftData.deliveryDate);
		if (!Number.isNaN(candidate.getTime())) {
			parsedDeliveryDate = candidate;
		}
	}

	const itemNotesSummary = draftLines
		.filter((l: any) => typeof l.notes === 'string' && l.notes.trim().length > 0)
		.map((l: any) => `${l.productName || 'Ítem'}: ${String(l.notes).trim()}`)
		.join(' | ');

	const extraNotes = [draftData.notes, params.paymentNotes?.trim(), itemNotesSummary]
		.filter(Boolean)
		.join(' · ');

	const chatService = deps.getChatService();
	let linkedCustomer: { id: string; code: string; name: string; phone: string } | null = null;
	if (deps.getCustomerService) {
		try {
			const draftCustomerName =
				typeof draftData.customerName === 'string' ? draftData.customerName.trim() : '';
			const fallbackName =
				typeof params.customerName === 'string' ? params.customerName.trim() : '';
			const upsertRes = await deps.getCustomerService().upsertCustomerByPhone({
				businessId: params.businessId,
				phone: params.customerPhone,
				name: draftCustomerName || fallbackName || undefined,
				overwriteName: Boolean(draftCustomerName),
				source: channel,
				nameSource: 'order'
			});
			if (upsertRes?.customer) {
				linkedCustomer = {
					id: upsertRes.customer.id,
					code: upsertRes.customer.code,
					name: upsertRes.customer.name,
					phone: upsertRes.customer.phone
				};
				if (upsertRes.created || upsertRes.updated) {
					await chatService
						.updateContactName(params.businessId, params.customerPhone, upsertRes.customer.name, channel)
						.catch(() => {});
					chatService.broadcast(params.businessId, {
						type: 'whatsapp:contact_updated',
						businessId: params.businessId,
						channel,
						phone: params.customerPhone,
						name: upsertRes.customer.name,
						customerId: upsertRes.customer.id,
						customerCode: upsertRes.customer.code
					});
				}
			}
		} catch (customerErr) {
			console.warn('[BotOrderDrafts] No se pudo vincular cliente al finalizar borrador:', customerErr);
		}
	}

	const targetOrderStatus: 'pending' | 'unconfirmed' =
		params.orderStatus === 'unconfirmed' ? 'unconfirmed' : 'pending';
	const hasValidPaidAmount =
		typeof params.paidAmount === 'number' &&
		Number.isFinite(params.paidAmount) &&
		params.paidAmount >= 0;

	const created = await orderService.createOrder({
		businessId: params.businessId,
		customerId: linkedCustomer?.id ?? null,
		customerName:
			draftData.customerName || linkedCustomer?.name || params.customerName || `Cliente ${channelLabel}`,
		customerPhone: linkedCustomer?.phone || params.customerPhone,
		status: targetOrderStatus,
		...(hasValidPaidAmount ? { paidAmount: params.paidAmount } : {}),
		transactionId: params.customerPhone,
		deliveryDate: parsedDeliveryDate,
		notes: `[Bot ${channelLabel} ${params.customerPhone}]${extraNotes ? ` ${extraNotes}` : ''}`.trim(),
		lines: draftLines.map((l) => ({
			salesProductId: l.salesProductId,
			quantity: l.quantity,
			...(typeof l.unitPrice === 'number' ? { unitPrice: l.unitPrice } : {}),
			fulfillmentType: 'preorder' as const,
			...(l.notes ? { notes: l.notes } : {}),
			...(l.configuration ? { configuration: l.configuration } : {})
		}))
	});

	await db
		.update(orders)
		.set({ transactionId: params.customerPhone })
		.where(eq(orders.id, created.id));

	await db
		.update(drafts)
		.set({ status: 'committed', updatedAt: new Date() })
		.where(eq(drafts.id, summary.draft.id));

	chatService.broadcast(params.businessId, {
		type: 'whatsapp:draft_updated',
		businessId: params.businessId,
		channel,
		phone: params.customerPhone,
		draft: null
	});

	const shouldBroadcastOrder = params.broadcastOrder !== false;
	if (shouldBroadcastOrder) {
		try {
			const fullOrder = await db.query.orders.findFirst({
				where: eq(orders.id, created.id)
			});
			const createdItems = await db.query.orderItems.findMany({
				where: eq(orderItems.orderId, created.id)
			});
			chatService.broadcast(params.businessId, {
				type: 'whatsapp:unconfirmed_order_created',
				businessId: params.businessId,
				channel,
				phone: params.customerPhone,
				order: {
					...(fullOrder || created),
					items: createdItems || []
				}
			});
		} catch (broadcastErr) {
			console.warn('[BotOrderDrafts] No se pudo emitir SSE del pedido creado:', broadcastErr);
		}
	}

	const business = await db.query.businesses.findFirst({
		where: eq(businesses.id, params.businessId)
	});
	const currency = business?.settings?.currencySymbol || '$';
	const useEmojis = business?.settings?.integrations?.bot?.useEmojis === true;
	const displayName = draftData.customerName || params.customerName || '';

	await chatService.recordChatEvent?.({
		businessId: params.businessId,
		channel,
		customerPhone: params.customerPhone,
		type: 'order_created',
		mode: params.actor?.type === 'user' ? 'manual' : 'system',
		actorType: params.actor?.type ?? 'system',
		actorUserId: params.actor?.userId ?? null,
		actorName: params.actor?.name ?? null,
		messageId: params.triggerMessageId ?? null,
		title: `Pedido #${created.orderNumber} creado`,
		summary: `${targetOrderStatus === 'unconfirmed' ? 'Por confirmar pago' : 'En producción'} · ${currency}${created.totalAmount.toLocaleString('es-AR')}`,
		payload: {
			orderId: created.id,
			orderNumber: created.orderNumber,
			orderStatus: created.status,
			totalAmount: created.totalAmount,
			paidAmount: created.paidAmount
		}
	});

	return {
		fromDraft: true,
		orderCreated: {
			orderId: created.id,
			orderNumber: created.orderNumber,
			totalAmount: created.totalAmount,
			status: created.status,
			paidAmount: created.paidAmount,
			alreadyBroadcasted: shouldBroadcastOrder
		},
		replyText: normalizeBotMarkdown(
			`¡Muchas gracias${displayName ? ` ${displayName}` : ''}! Recibimos tu comprobante y registramos tu pedido **#${created.orderNumber}** por **${currency}${created.totalAmount.toLocaleString('es-AR')}**. Un encargado verificará el pago para confirmarlo a la brevedad.`,
			{ useEmojis }
		)
	};
}
