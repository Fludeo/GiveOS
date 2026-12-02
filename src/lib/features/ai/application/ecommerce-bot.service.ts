import { getServices } from '#lib/server/container';
import { getAiProvider, type AiProviderType } from './ai-provider-factory';
import type { AiMessage, AiTool } from '../domain/ai-provider.interface';
import { getDb } from '#lib/server/db/index';
import { businesses, salesProducts, orders, orderItems, drafts } from '#lib/server/db/schema';
import { eq, and, desc } from 'drizzle-orm';
import { formatSmartDateTime } from '#lib/utils/format-date';
import { getChatService } from '#lib/features/messaging/application/chat.service';
import type {
	ChatOrderDraftItem,
	ChatOrderDraftSummary,
	MessagingChannelId
} from '#lib/features/messaging/domain/chat.entity';

import type { BotSettingsConfig, BotToneLevel } from '../domain/bot-config.entity';
import {
	buildBotSystemPrompt,
	buildBusinessContextBlock,
	DEFAULT_BOT_CONFIG,
	DEFAULT_BOT_PROMPT,
	GLOBAL_BOT_SYSTEM_PROMPT
} from '../domain/bot-config.entity';
import { normalizeBotMarkdown } from '../domain/bot-message-formatter';
import {
	isPromptExtractionAttempt,
	getSafeGuardRefusal,
	sanitizeBotOutput
} from '../domain/prompt-guard.utils';

export { DEFAULT_BOT_PROMPT, buildBotSystemPrompt, DEFAULT_BOT_CONFIG };
export { isPromptExtractionAttempt, getSafeGuardRefusal, sanitizeBotOutput };
export type { BotSettingsConfig };
export { getHumanDelaySeconds, getHumanDelayMs, waitHumanDelay } from '../domain/human-delay.utils';

export interface BotProcessInput {
	businessId: string;
	channel?: MessagingChannelId;
	customerPhone: string;
	customerName?: string;
	messageText: string;
	chatHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
	customSystemPrompt?: string;
	aiProvider?: AiProviderType;
}

export interface BotProcessOutput {
	replyText: string;
	toolExecuted?: string;
	toolArgs?: any;
	toolResult?: any;
	orderCreated?: {
		orderId: string;
		orderNumber: string;
		totalAmount: number;
	};
}

export function isPaymentProofMessage(text: string): boolean {
	const normalized = text.trim().toLowerCase();
	if (!normalized) return false;
	return (
		normalized.includes('comprobante') ||
		normalized.includes('ya transferí') ||
		normalized.includes('ya transferi') ||
		normalized === 'transferido' ||
		normalized.includes('ya pagué') ||
		normalized.includes('ya pague')
	);
}

const DRAFT_EXPIRE_MS = 24 * 60 * 60 * 1000; // 24 horas: caduca automáticamente
const DRAFT_STALE_PROMPT_MS = 4 * 60 * 60 * 1000; // 4 horas: pregunta si desea retomar

const ORDER_STATUS_ES: Record<string, string> = {
	unconfirmed: 'Pendiente de confirmación de pago (en revisión por un encargado)',
	pending: 'Confirmado / En producción',
	completed: 'Completado / Entregado',
	cancelled: 'Cancelado / Rechazado'
};

export class EcommerceBotService {
	private getDraftSessionId(channel: MessagingChannelId, customerPhone: string): string {
		return `bot:${channel}:${customerPhone.trim()}`;
	}

	private parseDraftSessionId(sessionId?: string | null): {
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

	buildDraftSummaryFromRecord(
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

		const parsedSession = this.parseDraftSessionId(draft.sessionId);
		const channel = parsedSession?.channel || fallbackChannel;
		const phone = parsedSession?.phone || fallbackPhone;
		const data = orderEntry.data || {};
		const items: ChatOrderDraftItem[] = Array.isArray(data.lines)
			? data.lines.map((l: any) => ({
					salesProductId: String(l.salesProductId || ''),
					productName: String(l.productName || 'Producto'),
					unitPrice: Number(l.unitPrice) || 0,
					quantity: Number(l.quantity) || 1,
					fulfillmentType: l.fulfillmentType === 'immediate' ? 'immediate' : 'preorder'
				}))
			: [];

		const estimatedTotal = items.reduce((acc, l) => acc + l.unitPrice * l.quantity, 0);
		const missingFields: string[] = [];
		if (items.length === 0) missingFields.push('productos y cantidades');
		if (!data.deliveryDate) missingFields.push('fecha y horario de entrega/retiro');
		if (!data.customerName) missingFields.push('nombre completo del cliente');

		return {
			draftId: draft.id,
			sessionId: draft.sessionId || this.getDraftSessionId(channel, phone),
			phone,
			channel,
			customerName: String(data.customerName || ''),
			deliveryDate: String(data.deliveryDate || ''),
			notes: String(data.notes || ''),
			items,
			estimatedTotal,
			missingFields,
			readyForPayment: missingFields.length === 0,
			updatedAt: draft.updatedAt instanceof Date ? draft.updatedAt.toISOString() : new Date().toISOString()
		};
	}

	async listActiveOrderDrafts(businessId: string): Promise<ChatOrderDraftSummary[]> {
		const db = getDb();
		const activeDrafts = await db.query.drafts.findMany({
			where: and(eq(drafts.businessId, businessId), eq(drafts.status, 'active')),
			orderBy: [desc(drafts.updatedAt)]
		});

		const nowMs = Date.now();
		const results: ChatOrderDraftSummary[] = [];
		for (const d of activeDrafts) {
			if (!d.sessionId?.startsWith('bot:')) continue;
			// Expiración automática lazy tras 24h sin actividad
			const updatedMs = d.updatedAt instanceof Date ? d.updatedAt.getTime() : 0;
			if (updatedMs > 0 && nowMs - updatedMs > DRAFT_EXPIRE_MS) {
				await db
					.update(drafts)
					.set({ status: 'discarded', updatedAt: new Date() })
					.where(eq(drafts.id, d.id));
				continue;
			}
			const summary = this.buildDraftSummaryFromRecord(d as any);
			if (summary && summary.phone) {
				results.push(summary);
			}
		}
		return results;
	}

	/**
	 * Busca el borrador activo del cliente, caducándolo automáticamente si superó 24h sin actividad.
	 */
	private async getFreshActiveDraft(
		businessId: string,
		sessionId: string
	): Promise<{ draft: any | null; isStale: boolean; ageHours: number }> {
		const db = getDb();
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
		if (ageMs > DRAFT_EXPIRE_MS) {
			await db
				.update(drafts)
				.set({ status: 'discarded', updatedAt: new Date() })
				.where(eq(drafts.id, active.id));
			return { draft: null, isStale: false, ageHours: 0 };
		}

		return {
			draft: active,
			isStale: ageMs >= DRAFT_STALE_PROMPT_MS,
			ageHours: Math.max(1, Math.round(ageMs / (60 * 60 * 1000)))
		};
	}

	async updateOrderDraft(params: {
		businessId: string;
		draftId?: string | null;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
		deliveryDate?: string;
		notes?: string;
		items?: ChatOrderDraftItem[];
	}): Promise<ChatOrderDraftSummary> {
		const channel = params.channel || 'whatsapp';
		const sessionId = this.getDraftSessionId(channel, params.customerPhone);
		const { draftService } = getServices();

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
				? params.items.filter((i) => i.salesProductId && i.quantity > 0)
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

		const summary = this.buildDraftSummaryFromRecord(
			updated.summary.draft as any,
			channel,
			params.customerPhone
		)!;

		getChatService().broadcast(params.businessId, {
			type: 'whatsapp:draft_updated',
			businessId: params.businessId,
			channel,
			phone: params.customerPhone,
			draft: summary
		});

		return summary;
	}

	async discardOrderDraft(params: {
		businessId: string;
		draftId?: string | null;
		channel?: MessagingChannelId;
		customerPhone: string;
	}): Promise<void> {
		const db = getDb();
		const channel = params.channel || 'whatsapp';
		const sessionId = this.getDraftSessionId(channel, params.customerPhone);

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

		getChatService().broadcast(params.businessId, {
			type: 'whatsapp:draft_updated',
			businessId: params.businessId,
			channel,
			phone: params.customerPhone,
			draft: null
		});
	}

	private readonly tools: AiTool[] = [
		{
			name: 'get_catalog',
			description:
				'Devuelve la lista de productos y servicios disponibles en el catálogo de venta del negocio, con sus códigos, nombres y precios.',
			parameters: {
				type: 'object',
				properties: {},
				required: []
			}
		},
		{
			name: 'get_business_info',
			description:
				'Devuelve información general sobre el negocio: nombre, descripción, horarios de atención y datos de contacto.',
			parameters: {
				type: 'object',
				properties: {},
				required: []
			}
		},
		{
			name: 'get_customer_orders',
			description:
				'Consulta los últimos pedidos de este cliente (estado actual, fecha de entrega, productos, monto total, monto pagado y saldo pendiente). Úsala cuando el cliente pregunte por el estado de su pedido, su pago o quiera repetir un pedido anterior.',
			parameters: {
				type: 'object',
				properties: {},
				required: []
			}
		},
		{
			name: 'upsert_order_draft',
			description:
				'Guarda o actualiza progresivamente el borrador del pedido del cliente mientras conversan. Permite enviar datos parciales (productos, cantidades, fecha de entrega, nombre o notas) y devuelve qué datos faltan y el total estimado.',
			parameters: {
				type: 'object',
				properties: {
					customer_name: {
						type: 'string',
						description: 'Nombre del cliente o persona que retira/recibe'
					},
					items: {
						type: 'array',
						description: 'Lista de ítems o productos solicitados',
						items: {
							type: 'object',
							properties: {
								product_code_or_name: {
									type: 'string',
									description: 'Código o nombre del producto o servicio'
								},
								quantity: {
									type: 'number',
									description: 'Cantidad solicitada'
								}
							}
						}
					},
					delivery_date: {
						type: 'string',
						description: 'Fecha y hora estimada de retiro, entrega o turno (ej: 2026-10-30 16:00)'
					},
					notes: {
						type: 'string',
						description: 'Notas adicionales, especificaciones o detalles del pedido'
					}
				},
				required: []
			}
		}
	];

	/**
	 * Finaliza el borrador activo del cliente cuando envía su comprobante de pago,
	 * creando la orden en estado 'unconfirmed' lista para confirmación humana.
	 */
	async finalizeDraftOnPaymentProof(params: {
		businessId: string;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
	}): Promise<{
		orderCreated?: BotProcessOutput['orderCreated'];
		replyText: string;
		fromDraft: boolean;
	}> {
		const channel = params.channel || 'whatsapp';
		const channelLabel = channel.toUpperCase();
		const sessionId = this.getDraftSessionId(channel, params.customerPhone);
		const { draftService, orderService } = getServices();
		const db = getDb();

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
			fulfillmentType: 'preorder' | 'immediate';
		}> = Array.isArray(draftData.lines) ? draftData.lines : [];

		if (draftLines.length === 0) {
			const name = params.customerName || 'cliente';
			return {
				fromDraft: false,
				replyText: `¡Muchas gracias ${name}! ✨ Recibimos tu aviso de pago. Un encargado del negocio está verificando la transferencia en la cuenta para confirmar tu pedido a la brevedad.`
			};
		}

		let parsedDeliveryDate: Date | undefined = undefined;
		if (draftData.deliveryDate) {
			const candidate = new Date(draftData.deliveryDate);
			if (!Number.isNaN(candidate.getTime())) {
				parsedDeliveryDate = candidate;
			}
		}

		const created = await orderService.createOrder({
			businessId: params.businessId,
			customerName:
				draftData.customerName || params.customerName || `Cliente ${channelLabel}`,
			status: 'unconfirmed',
			transactionId: params.customerPhone,
			deliveryDate: parsedDeliveryDate,
			notes: `[Bot ${channelLabel} ${params.customerPhone}] [Comprobante recibido - Atención humana requerida] ${draftData.notes || ''}`.trim(),
			lines: draftLines
		});

		await db
			.update(orders)
			.set({ transactionId: params.customerPhone })
			.where(eq(orders.id, created.id));

		await db
			.update(drafts)
			.set({ status: 'committed', updatedAt: new Date() })
			.where(eq(drafts.id, summary.draft.id));

		getChatService().broadcast(params.businessId, {
			type: 'whatsapp:draft_updated',
			businessId: params.businessId,
			channel,
			phone: params.customerPhone,
			draft: null
		});

		const business = await db.query.businesses.findFirst({
			where: eq(businesses.id, params.businessId)
		});
		const currency = business?.settings?.currencySymbol || '$';
		const useEmojis = business?.settings?.integrations?.bot?.useEmojis === true;
		const displayName = draftData.customerName || params.customerName || '';

		return {
			fromDraft: true,
			orderCreated: {
				orderId: created.id,
				orderNumber: created.orderNumber,
				totalAmount: created.totalAmount
			},
			replyText: normalizeBotMarkdown(
				`¡Muchas gracias${displayName ? ` ${displayName}` : ''}! Recibimos tu comprobante y registramos tu pedido **#${created.orderNumber}** por **${currency}${created.totalAmount.toLocaleString('es-AR')}**. Un encargado verificará el pago para confirmarlo a la brevedad.`,
				{ useEmojis }
			)
		};
	}

	async processMessage(input: BotProcessInput): Promise<BotProcessOutput> {
		const db = getDb();
		const channelLabel = (input.channel || 'whatsapp').toUpperCase();

		// 1. Obtener datos del negocio y configuración para contextualizar al modelo
		const business = await db.query.businesses.findFirst({
			where: eq(businesses.id, input.businessId)
		});

		const botConfig = business?.settings?.integrations?.bot;
		const toneLevel: BotToneLevel =
			botConfig?.toneLevel === 1 ||
			botConfig?.toneLevel === 2 ||
			botConfig?.toneLevel === 3 ||
			botConfig?.toneLevel === 4
				? botConfig.toneLevel
				: 2;
		const useEmojis = botConfig?.useEmojis === true;
		const temperature = toneLevel >= 3 ? 0.0 : 0.05;
		const maxOutputTokens = 320;
		const topP = 0.8;

		const isLocalDev = process.env.NODE_ENV !== 'production';
		const resolvedProviderOverride: AiProviderType | undefined = isLocalDev
			? input.aiProvider || botConfig?.aiProvider
			: undefined;
		const aiProvider = getAiProvider(resolvedProviderOverride);

		const businessName = business?.name || 'nuestro negocio';
		const currency = business?.settings?.currencySymbol || '$';

		// Guardia de seguridad: nunca revelar el system prompt ante intentos de extracción
		if (isPromptExtractionAttempt(input.messageText)) {
			console.warn(
				`[EcommerceBotService] Intento de extracción de System Prompt bloqueado para ${input.customerPhone}`
			);
			return {
				replyText: normalizeBotMarkdown(getSafeGuardRefusal(businessName), { useEmojis })
			};
		}

		// Si el cliente envió su comprobante, finalizar el borrador activo en orden lista para confirmación humana
		if (isPaymentProofMessage(input.messageText)) {
			const finalized = await this.finalizeDraftOnPaymentProof({
				businessId: input.businessId,
				channel: input.channel || 'whatsapp',
				customerPhone: input.customerPhone,
				customerName: input.customerName
			});
			return {
				replyText: normalizeBotMarkdown(finalized.replyText, { useEmojis }),
				toolExecuted: finalized.fromDraft ? 'finalize_order_draft' : undefined,
				orderCreated: finalized.orderCreated
			};
		}

		const paymentInstructions = botConfig?.paymentInstructions?.trim() || '';
		const customRules = botConfig?.customRules?.trim() || '';

		// System prompt GLOBAL 100% estático (reutiliza un único cache global en Gemini y Ollama entre todos los negocios)
		// Solo se sobreescribe si /chat-test envía explícitamente un customSystemPrompt distinto al global
		const systemPrompt = input.customSystemPrompt?.trim() || GLOBAL_BOT_SYSTEM_PROMPT;
		const businessContextBlock = buildBusinessContextBlock({
			name: businessName,
			description: business?.description,
			openingHours: business?.openingHours,
			currencySymbol: currency,
			paymentInstructions,
			toneLevel,
			useEmojis,
			customRules
		});

		// Calcular fecha/hora del mensaje actual (se adjunta solo al último mensaje del usuario para no invalidar el KV-cache del systemPrompt)
		const tz = business?.settings?.timezone || 'America/Argentina/Buenos_Aires';
		const now = new Date();
		const humanNow = new Intl.DateTimeFormat('es-AR', {
			timeZone: tz,
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(now);
		const isoToday = new Intl.DateTimeFormat('en-CA', {
			timeZone: tz,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(now);

		const catalogMode = botConfig?.catalogMode || 'all';
		const allowedProductIds =
			catalogMode === 'selected' && Array.isArray(botConfig?.allowedProductIds)
				? new Set(botConfig.allowedProductIds)
				: null;

		// 2. Construir historial de mensajes (prefijo 100% estable; fecha/hora exacta + nota de draft tibio solo en el último mensaje)
		const activeChannel = input.channel || 'whatsapp';
		const sessionIdForDraft = this.getDraftSessionId(activeChannel, input.customerPhone);
		const freshDraftInfo = await this.getFreshActiveDraft(input.businessId, sessionIdForDraft);
		let staleDraftHint = '';
		if (freshDraftInfo.draft && freshDraftInfo.isStale) {
			const summary = this.buildDraftSummaryFromRecord(
				freshDraftInfo.draft,
				activeChannel,
				input.customerPhone
			);
			if (summary && summary.items.length > 0) {
				const itemsDesc = summary.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ');
				staleDraftHint = `\n[Nota interna: el cliente tiene un borrador abierto hace ${freshDraftInfo.ageHours}h con: ${itemsDesc}. Pregúntale amablemente si desea continuar con ese pedido o armar uno nuevo.]`;
			}
		}

		const userMessageWithTime = `[Fecha/hora actual: ${humanNow} (${isoToday})]${staleDraftHint}\n${input.messageText}`;
		const messages: AiMessage[] = [
			{ role: 'system', content: systemPrompt },
			{ role: 'user', content: businessContextBlock },
			{
				role: 'assistant',
				content: 'Entendido. Aplicaré el contexto, el tono, las reglas de brevedad y el formato de este negocio.'
			},
			...input.chatHistory.map((h) => ({
				role: (h.role === 'assistant' ? 'assistant' : 'user') as any,
				content: h.text
			})),
			{ role: 'user', content: userMessageWithTime }
		];

		// 3. Ejecutar primera llamada al modelo (parámetros deterministas y concisos)
		const response = await aiProvider.chat({
			messages,
			tools: this.tools,
			temperature,
			topP,
			maxOutputTokens
		});

		let toolExecuted: string | undefined = undefined;
		let orderCreated: BotProcessOutput['orderCreated'] = undefined;

		// 4. Si el modelo solicitó ejecutar herramientas, resolverlas
		if (response.toolCalls && response.toolCalls.length > 0) {
			const toolCall = response.toolCalls[0];
			toolExecuted = toolCall.name;

			let toolResultContent = '';

			if (toolCall.name === 'get_catalog') {
				const allProducts = await db.query.salesProducts.findMany({
					where: and(
						eq(salesProducts.businessId, input.businessId),
						eq(salesProducts.isActive, true)
					)
				});

				const products = allowedProductIds
					? allProducts.filter((p) => allowedProductIds.has(p.id))
					: allProducts;

				const catalogSummary = products.map((p) => ({
					codigo: p.code,
					nombre: p.name,
					descripcion: p.description,
					precio: `${currency}${p.salePrice}`
				}));

				toolResultContent = JSON.stringify(catalogSummary);
			} else if (toolCall.name === 'get_business_info') {
				toolResultContent = JSON.stringify({
					negocio: businessName,
					descripcion: business?.description || 'Venta de productos y atención al cliente',
					horarios: business?.openingHours || 'Consultar por mensaje',
					contacto: business?.whatsapp || '',
					moneda: currency,
					...(paymentInstructions ? { datosPago: paymentInstructions } : {})
				});
			} else if (toolCall.name === 'get_customer_orders') {
				const customerOrders = await db.query.orders.findMany({
					where: and(
						eq(orders.businessId, input.businessId),
						eq(orders.transactionId, input.customerPhone)
					),
					orderBy: [desc(orders.createdAt)],
					limit: 5
				});

				if (customerOrders.length === 0) {
					toolResultContent = JSON.stringify({
						pedidos: [],
						mensaje: 'Este cliente no tiene pedidos registrados todavía.'
					});
				} else {
					const enriched = await Promise.all(
						customerOrders.map(async (ord) => {
							const ordItems = await db.query.orderItems.findMany({
								where: eq(orderItems.orderId, ord.id)
							});
							const balance = Math.max(0, (ord.totalAmount || 0) - (ord.paidAmount || 0));
							return {
								numero: ord.orderNumber,
								estado: ORDER_STATUS_ES[ord.status] || ord.status,
								entrega: formatSmartDateTime(ord.deliveryDate),
								productos: ordItems.map((i) => `${i.quantity}x ${i.productName}`),
								total: `${currency}${(ord.totalAmount || 0).toLocaleString('es-AR')}`,
								pagado: `${currency}${(ord.paidAmount || 0).toLocaleString('es-AR')}`,
								saldoPendiente:
									ord.status === 'cancelled'
										? `${currency}0`
										: `${currency}${balance.toLocaleString('es-AR')}`
							};
						})
					);
					toolResultContent = JSON.stringify({ pedidos: enriched });
				}
			} else if (
				toolCall.name === 'upsert_order_draft' ||
				toolCall.name === 'create_unconfirmed_order'
			) {
				try {
					const args = toolCall.arguments || {};
					const { draftService, orderService } = getServices();
					const fullCatalog = await orderService.listSalesProducts(input.businessId);
					const catalog = allowedProductIds
						? fullCatalog.filter((p) => allowedProductIds.has(p.id))
						: fullCatalog;

					const channel = input.channel || 'whatsapp';
					const sessionId = this.getDraftSessionId(channel, input.customerPhone);
					const currentSummary = await draftService.getOrCreateActiveDraft(
						input.businessId,
						sessionId,
						`Pedido ${channelLabel} ${input.customerPhone}`
					);
					const existingEntry = currentSummary.draft.payload.entries.find(
						(e) => e.entityType === 'order'
					);
					const prevData = existingEntry?.data || {};

					const resolvedLines: Array<{
						salesProductId: string;
						productName: string;
						unitPrice: number;
						quantity: number;
						fulfillmentType: 'preorder' | 'immediate';
					}> = Array.isArray(prevData.lines) ? [...prevData.lines] : [];

					if (Array.isArray(args.items) && args.items.length > 0) {
						resolvedLines.length = 0;
						for (const item of args.items) {
							const search = String(item.product_code_or_name || '').toLowerCase().trim();
							if (!search) continue;
							const found = catalog.find(
								(p) =>
									p.code.toLowerCase() === search ||
									p.name.toLowerCase().includes(search) ||
									search.includes(p.name.toLowerCase())
							);

							if (found) {
								resolvedLines.push({
									salesProductId: found.id,
									productName: found.name,
									unitPrice: found.salePrice,
									quantity: Number(item.quantity) || 1,
									fulfillmentType:
										args.delivery_date || prevData.deliveryDate ? 'preorder' : 'immediate'
								});
							}
						}
					}

					const mergedData = {
						customerName: args.customer_name || prevData.customerName || '',
						deliveryDate: args.delivery_date || prevData.deliveryDate || '',
						notes: args.notes || prevData.notes || '',
						lines: resolvedLines
					};

					const upserted = await draftService.upsertEntry({
						businessId: input.businessId,
						draftId: currentSummary.draft.id,
						sessionId,
						entryId: 'order-1',
						entityType: 'order',
						action: 'create',
						data: mergedData,
						merge: false
					});

					const liveDraftSummary = this.buildDraftSummaryFromRecord(
						upserted.summary.draft as any,
						channel,
						input.customerPhone
					);
					if (liveDraftSummary) {
						getChatService().broadcast(input.businessId, {
							type: 'whatsapp:draft_updated',
							businessId: input.businessId,
							channel,
							phone: input.customerPhone,
							draft: liveDraftSummary
						});
					}

					const estimatedTotal = resolvedLines.reduce(
						(acc, l) => acc + (l.unitPrice || 0) * (l.quantity || 1),
						0
					);

					const missingFields: string[] = [];
					if (resolvedLines.length === 0) missingFields.push('productos y cantidades');
					if (!mergedData.deliveryDate) missingFields.push('fecha y horario de entrega/retiro');
					if (!mergedData.customerName) missingFields.push('nombre completo del cliente');

					toolResultContent = JSON.stringify({
						exito: true,
						draftId: currentSummary.draft.id,
						customerName: mergedData.customerName || null,
						deliveryDate: mergedData.deliveryDate || null,
						items: resolvedLines.map((l) => ({
							producto: l.productName,
							cantidad: l.quantity,
							subtotal: `${currency}${(l.unitPrice * l.quantity).toLocaleString('es-AR')}`
						})),
						estimatedTotal: `${currency}${estimatedTotal.toLocaleString('es-AR')}`,
						missingFields,
						readyForPayment: missingFields.length === 0,
						paymentInstructions: paymentInstructions || null
					});
				} catch (err: any) {
					toolResultContent = JSON.stringify({
						exito: false,
						error: err.message
					});
				}
			}

			// 5. Devolver el resultado de la herramienta al modelo con instrucción contextual para generar la respuesta final
			const assistantActionText =
				response.content?.trim() ||
				(toolCall.name === 'get_catalog'
					? 'Consultando el catálogo de productos disponibles...'
					: toolCall.name === 'get_business_info'
						? 'Consultando la información del negocio...'
						: 'Procesando el pedido...');

			messages.push({
				role: 'assistant',
				content: assistantActionText
			});

			let toolPromptInstruction = '';
			if (toolCall.name === 'get_catalog') {
				toolPromptInstruction = `[Resultado del sistema para get_catalog]:\n${toolResultContent}\n\nInstrucción: Presenta amablemente estos productos al cliente de forma atractiva, clara y con sus respectivos precios, e invítalo a elegir el que desee.`;
			} else if (toolCall.name === 'get_business_info') {
				toolPromptInstruction = `[Resultado del sistema para get_business_info]:\n${toolResultContent}\n\nInstrucción: Brinda amablemente los datos del negocio al cliente de forma clara y cordial.`;
			} else if (toolCall.name === 'create_unconfirmed_order') {
				toolPromptInstruction = `[Resultado del sistema para create_unconfirmed_order]:\n${toolResultContent}\n\nInstrucción: Confirma al cliente que su pedido fue registrado con el número de orden y monto total, e indícale amablemente los siguientes pasos para coordinar la entrega o confirmación según tus directivas.`;
			} else {
				toolPromptInstruction = `[Resultado del sistema para ${toolCall.name}]:\n${toolResultContent}\n\nInstrucción: Responde amablemente al cliente utilizando esta información.`;
			}

			messages.push({
				role: 'user',
				content: toolPromptInstruction
			});

			let finalReply = '';
			try {
				const secondResponse = await aiProvider.chat({
					messages,
					temperature,
					topP,
					maxOutputTokens
				});
				finalReply = secondResponse.content?.trim() || '';
			} catch (secondErr) {
				console.error('[EcommerceBotService] Error en respuesta de síntesis tras tool call:', secondErr);
			}

			// Fallback determinista estandarizado si el modelo no produjo texto o repitió placeholders
			if (
				!finalReply ||
				finalReply.includes('[Ejecutando') ||
				finalReply.toLowerCase().includes('no tengo acceso a un catálogo')
			) {
				if (toolCall.name === 'get_catalog') {
					try {
						const prods = JSON.parse(toolResultContent);
						if (Array.isArray(prods) && prods.length > 0) {
							const list = prods
								.map(
									(p) =>
										`- **${p.nombre}** — ${p.precio}${p.descripcion ? ` (${p.descripcion})` : ''}`
								)
								.join('\n');
							finalReply = `**Catálogo disponible:**\n${list}\n\n¿Qué producto te gustaría encargar?`;
						} else {
							finalReply = 'Por el momento no tenemos productos activos en el catálogo.';
						}
					} catch {
						finalReply = '¿Qué producto te gustaría consultar o encargar?';
					}
				} else if (
					toolCall.name === 'upsert_order_draft' ||
					toolCall.name === 'create_unconfirmed_order'
				) {
					try {
						const parsed = JSON.parse(toolResultContent);
						if (parsed?.readyForPayment) {
							finalReply = `**Resumen de tu pedido:**\n**Total estimado:** ${parsed.estimatedTotal}${parsed.paymentInstructions ? `\n${parsed.paymentInstructions}` : ''}\n\nCuando realices el pago, responde **"comprobante"** para confirmar tu pedido.`;
						} else if (Array.isArray(parsed?.missingFields) && parsed.missingFields.length > 0) {
							finalReply = `Anotado. Para completar tu pedido, ¿me indicas ${parsed.missingFields[0]}?`;
						}
					} catch {
						finalReply = 'Anotado. Seguimos armando tu pedido.';
					}
				}
			}

			return {
				replyText: normalizeBotMarkdown(sanitizeBotOutput(finalReply, businessName), { useEmojis }),
				toolExecuted,
				toolArgs: toolCall.arguments,
				toolResult: toolResultContent,
				orderCreated
			};
		}

		return {
			replyText: normalizeBotMarkdown(sanitizeBotOutput(response.content, businessName), {
				useEmojis
			}),
			toolExecuted,
			orderCreated
		};
	}
}

// Singleton
let _ecommerceBotService: EcommerceBotService | null = null;
export function getEcommerceBotService(): EcommerceBotService {
	if (!_ecommerceBotService) {
		_ecommerceBotService = new EcommerceBotService();
	}
	return _ecommerceBotService;
}
