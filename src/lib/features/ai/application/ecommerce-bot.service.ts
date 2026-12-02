import { getServices } from '#lib/server/container';
import { getAiProvider, type AiProviderType } from './ai-provider-factory';
import type { AiMessage, AiTool } from '../domain/ai-provider.interface';
import { getDb } from '#lib/server/db/index';
import { businesses, salesProducts, orders, drafts } from '#lib/server/db/schema';
import { eq, and } from 'drizzle-orm';
import type { MessagingChannelId } from '#lib/features/messaging/domain/chat.entity';

import type { BotSettingsConfig } from '../domain/bot-config.entity';
import {
	buildBotSystemPrompt,
	DEFAULT_BOT_CONFIG,
	DEFAULT_BOT_PROMPT
} from '../domain/bot-config.entity';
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

export class EcommerceBotService {
	private getDraftSessionId(channel: MessagingChannelId, customerPhone: string): string {
		return `bot:${channel}:${customerPhone.trim()}`;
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

		const created = await orderService.createOrder({
			businessId: params.businessId,
			customerName:
				draftData.customerName || params.customerName || `Cliente ${channelLabel}`,
			deliveryDate: draftData.deliveryDate ? new Date(draftData.deliveryDate) : undefined,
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

		const business = await db.query.businesses.findFirst({
			where: eq(businesses.id, params.businessId)
		});
		const currency = business?.settings?.currencySymbol || '$';
		const displayName = draftData.customerName || params.customerName || '';

		return {
			fromDraft: true,
			orderCreated: {
				orderId: created.id,
				orderNumber: created.orderNumber,
				totalAmount: created.totalAmount
			},
			replyText: `¡Muchas gracias${displayName ? ` ${displayName}` : ''}! ✨ Recibimos tu comprobante y registramos tu pedido **#${created.orderNumber}** por **${currency}${created.totalAmount.toLocaleString('es-AR')}**. Un encargado humano ya fue notificado para verificar el pago y confirmarlo a la brevedad.`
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
				replyText: getSafeGuardRefusal(businessName)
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
				replyText: finalized.replyText,
				toolExecuted: finalized.fromDraft ? 'finalize_order_draft' : undefined,
				orderCreated: finalized.orderCreated
			};
		}

		const savedPrompt = botConfig?.systemPrompt?.trim();
		const paymentInstructions = botConfig?.paymentInstructions?.trim() || '';
		let systemPrompt =
			input.customSystemPrompt?.trim() ||
			savedPrompt ||
			buildBotSystemPrompt({
				name: businessName,
				description: business?.description,
				openingHours: business?.openingHours,
				currencySymbol: currency,
				paymentInstructions
			});

		if (paymentInstructions && !systemPrompt.includes(paymentInstructions)) {
			systemPrompt += `\n\nDATOS DE PAGO / SEÑA DEL NEGOCIO:\n${paymentInstructions}`;
		}

		const catalogMode = botConfig?.catalogMode || 'all';
		const allowedProductIds =
			catalogMode === 'selected' && Array.isArray(botConfig?.allowedProductIds)
				? new Set(botConfig.allowedProductIds)
				: null;

		// 2. Construir historial de mensajes
		const messages: AiMessage[] = [
			{ role: 'system', content: systemPrompt },
			...input.chatHistory.map((h) => ({
				role: (h.role === 'assistant' ? 'assistant' : 'user') as any,
				content: h.text
			})),
			{ role: 'user', content: input.messageText }
		];

		// 3. Ejecutar primera llamada al modelo
		const response = await aiProvider.chat({
			messages,
			tools: this.tools,
			temperature: 0.1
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

					await draftService.upsertEntry({
						businessId: input.businessId,
						draftId: currentSummary.draft.id,
						sessionId,
						entryId: 'order-1',
						entityType: 'order',
						action: 'create',
						data: mergedData,
						merge: false
					});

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
					temperature: 0.2
				});
				finalReply = secondResponse.content?.trim() || '';
			} catch (secondErr) {
				console.error('[EcommerceBotService] Error en respuesta de síntesis tras tool call:', secondErr);
			}

			// Fallback determinista si el modelo no produjo texto o repitió placeholders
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
										`🎂 *${p.nombre}* (${p.codigo}): ${p.precio}${p.descripcion ? ` - ${p.descripcion}` : ''}`
								)
								.join('\n');
							finalReply = `¡Hola! Con mucho gusto, aquí tienes nuestros productos disponibles:\n\n${list}\n\n¿Cuál te gustaría pedir o sobre cuál te gustaría más información? 😊`;
						} else {
							finalReply = 'Por el momento no tenemos productos activos en el catálogo. ¡Consúltanos más tarde!';
						}
					} catch {
						finalReply = 'Aquí tienes nuestro catálogo de productos disponibles. ¿Cuál te gustaría pedir?';
					}
				} else if (
					toolCall.name === 'upsert_order_draft' ||
					toolCall.name === 'create_unconfirmed_order'
				) {
					try {
						const parsed = JSON.parse(toolResultContent);
						if (parsed?.readyForPayment) {
							finalReply = `¡Perfecto! Ya tenemos tu pedido armado por un total estimado de *${parsed.estimatedTotal}*.${parsed.paymentInstructions ? `\n\n${parsed.paymentInstructions}` : ''}\n\nCuando realices el pago, responde *"comprobante"* para que un encargado lo verifique y confirme tu pedido.`;
						} else if (Array.isArray(parsed?.missingFields) && parsed.missingFields.length > 0) {
							finalReply = `¡Anotado! Para terminar de armar tu pedido, me faltaría saber: ${parsed.missingFields[0]}.`;
						}
					} catch {
						finalReply = '¡Anotado! Seguimos armando tu pedido.';
					}
				}
			}

			return {
				replyText: sanitizeBotOutput(finalReply, businessName),
				toolExecuted,
				toolArgs: toolCall.arguments,
				toolResult: toolResultContent,
				orderCreated
			};
		}

		return {
			replyText: sanitizeBotOutput(response.content, businessName),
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
