import { and, desc, eq } from 'drizzle-orm';
import type { AppDb } from '#lib/server/db/index';
import { drafts, orderItems, orders } from '#lib/server/db/schema';
import type { DomainEventBus } from '#lib/shared/kernel';
import { formatSmartDateTime } from '#lib/utils/format-date';
import {
	getProductAvailableStock,
	hasDirectStockTracking,
	hasProductStockTracking
} from '#lib/features/orders/domain/order.entity';
import {
	resolveProductConfiguration,
	type OrderItemConfiguration,
	type RawOptionSelectionInput
} from '#lib/features/orders/domain/product-options.entity';
import type { OrderService } from '#lib/features/orders/application/order.service';
import type { DraftService } from '#lib/features/drafts/application/draft.service';
import type { ChatService } from '#lib/features/messaging/application/chat.service';
import type {
	ChatOrderDraftSummary,
	MessagingChannelId
} from '#lib/features/messaging/domain/chat.entity';
import { getPushNotificationService } from '#lib/features/notifications/application/push-notification.service';
import {
	DEFAULT_NOTIFICATION_TOPICS,
	getEffectiveNotificationTopics
} from '#lib/features/notifications/domain/notification-topic.entity';
import {
	dispatchCustomTopicNotification,
	runStateTransitionHooks
} from './state-lifecycle-runner';

const customNotificationCooldownMap = new Map<string, number>();
const CUSTOM_NOTIFICATION_COOLDOWN_MS = 5 * 60_000;
import {
	getActiveStateTransitions,
	resolveManualTransitionsForState,
	validateFlowTransition,
	type AgentFlow,
	type ChatAgentFlowState,
	type ResolvedFlowTurn
} from '../domain/agent-flow.entity';
import type { AgentFlowService } from './agent-flow.service';
import { formatFlowTransitionsList } from './bot-flow-runtime';
import { buildBotDraftSummaryFromRecord, getBotDraftSessionId } from './bot-order-drafts.helper';

const ORDER_STATUS_ES: Record<string, string> = {
	unconfirmed: 'Pendiente de confirmación de pago (en revisión por un encargado)',
	pending: 'Confirmado / En producción',
	completed: 'Completado / Entregado',
	cancelled: 'Cancelado / Rechazado'
};

export interface BotToolExecutionContext {
	toolCall: { name: string; arguments?: Record<string, any> };
	businessId: string;
	business: any;
	businessName: string;
	currency: string;
	paymentInstructions: string;
	channel: MessagingChannelId;
	channelLabel: string;
	customerPhone: string;
	customerName?: string;
	now: Date;
	isSandbox: boolean;
	sessionChatId: string | null;
	allowedProductIds: Set<string> | null;
	allFlows: AgentFlow[];
	resolvedFlow: ResolvedFlowTurn | null;
	sandboxFlowState: ChatAgentFlowState | null;
	sandboxDraft: ChatOrderDraftSummary | null;
	db: AppDb;
	orderService: OrderService;
	draftService: DraftService;
	agentFlowService: AgentFlowService;
	chatService: ChatService;
	eventBus?: DomainEventBus;
	finalizeDraftOnPaymentProof: (params: {
		businessId: string;
		channel?: MessagingChannelId;
		customerPhone: string;
		customerName?: string;
		paymentNotes?: string;
	}) => Promise<{
		orderCreated?: { orderId: string; orderNumber: string; totalAmount: number };
		replyText: string;
		fromDraft: boolean;
	}>;
}

export interface BotToolExecutionResult {
	toolResultContent: string;
	resolvedFlow: ResolvedFlowTurn | null;
	sandboxFlowState: ChatAgentFlowState | null;
	sandboxDraft: ChatOrderDraftSummary | null;
	flowTransitionedTo?: {
		flowId: string;
		flowName: string;
		stateId: string;
		stateName: string;
		variables: Record<string, string>;
	};
	lifecycleLogs?: string[];
	orderCreated?: {
		orderId: string;
		orderNumber: string;
		totalAmount: number;
	};
}

export async function executeBotToolCall(
	ctx: BotToolExecutionContext
): Promise<BotToolExecutionResult> {
	const { toolCall } = ctx;
	let resolvedFlow = ctx.resolvedFlow;
	let currentSandboxFlowState = ctx.sandboxFlowState;
	let currentSandboxDraft = ctx.sandboxDraft;
	let flowTransitionedTo: BotToolExecutionResult['flowTransitionedTo'] = undefined;
	let lifecycleLogs: string[] = [];
	let orderCreated: BotToolExecutionResult['orderCreated'] = undefined;
	let toolResultContent = '';

	// Guard estricto de servidor: aunque todas las tools se declaran de forma fija para no romper el caché
	// de Gemini, solo se permite ejecutar las herramientas habilitadas en el estado actual del flujo.
	if (resolvedFlow) {
		if (toolCall.name === 'transition_flow') {
			const activeTransitions = getActiveStateTransitions(
				resolvedFlow.flow,
				resolvedFlow.state,
				ctx.allFlows
			);
			if (activeTransitions.length === 0) {
				return {
					toolResultContent: JSON.stringify({
						exito: false,
						error: `No hay transiciones salientes habilitadas en el estado "${resolvedFlow.state.name}".`
					}),
					resolvedFlow,
					sandboxFlowState: currentSandboxFlowState,
					sandboxDraft: currentSandboxDraft
				};
			}
		} else {
			const allowedSet = new Set<string>(resolvedFlow.state.allowedTools ?? []);
			if (!allowedSet.has(toolCall.name)) {
				const allowedList = [...allowedSet].join(', ') || 'ninguna';
				return {
					toolResultContent: JSON.stringify({
						exito: false,
						error: `La herramienta "${toolCall.name}" no está habilitada en el estado "${resolvedFlow.state.name}". Herramientas permitidas en este paso: ${allowedList}.`
					}),
					resolvedFlow,
					sandboxFlowState: currentSandboxFlowState,
					sandboxDraft: currentSandboxDraft
				};
			}
		}
	}

	if (toolCall.name === 'transition_flow' && resolvedFlow) {
		const args = toolCall.arguments || {};
		const targetType = args.target_type === 'flow' ? 'flow' : 'state';
		const targetId = String(args.target_id || '').trim();
		const incomingVars = args.variables && typeof args.variables === 'object' ? args.variables : {};

		const check = validateFlowTransition(
			ctx.allFlows,
			resolvedFlow.flow,
			resolvedFlow.state,
			targetType,
			targetId
		);

		if (!check.valid) {
			toolResultContent = JSON.stringify({
				exito: false,
				error: check.reason
			});
		} else {
			let blockedByMissingOptions: string[] = [];
			const leavingOrderState =
				(resolvedFlow.state.allowedTools ?? []).includes('upsert_order_draft') &&
				!(check.nextState.allowedTools ?? []).includes('upsert_order_draft');
			const isHandoffOrReset =
				(check.nextState.onEnter ?? []).some(
					(a) => a.enabled !== false && (a.type === 'pause_bot' || a.type === 'discard_draft')
				) ||
				/human|atenci[oó]n|cancel|inicio|saludo|descart/i.test(
					`${check.nextState.id} ${check.nextState.name}`
				);

			if (leavingOrderState && !isHandoffOrReset) {
				let draftLines: any[] = [];
				if (ctx.isSandbox) {
					draftLines = currentSandboxDraft?.items ?? [];
				} else {
					const sessionId = getBotDraftSessionId(ctx.channel, ctx.customerPhone);
					const activeSummary = await ctx.draftService.getOrCreateActiveDraft(
						ctx.businessId,
						sessionId,
						`Pedido ${ctx.channel.toUpperCase()} ${ctx.customerPhone}`
					);
					const orderEntry = activeSummary.draft.payload.entries.find(
						(e) => e.entityType === 'order'
					);
					draftLines = Array.isArray(orderEntry?.data?.lines) ? orderEntry.data.lines : [];
				}
				blockedByMissingOptions = draftLines
					.filter((l: any) => Array.isArray(l?.missingOptions) && l.missingOptions.length > 0)
					.map((l: any) => `${l.productName || 'Producto'}: elegir ${l.missingOptions.join(', ')}`);
			}

			if (blockedByMissingOptions.length > 0) {
				toolResultContent = JSON.stringify({
					exito: false,
					error: `No se puede avanzar todavía porque faltan opciones obligatorias en el borrador: ${blockedByMissingOptions.join('; ')}. Pregúntale al cliente y actualiza el borrador con upsert_order_draft.`
				});
			} else {
			const mergedVars: Record<string, string> = { ...resolvedFlow.variables };
			for (const [k, v] of Object.entries(incomingVars)) {
				if (v !== undefined && v !== null) {
					mergedVars[k] = String(v);
				}
			}

			const persistAiTransition = async (finalVars: Record<string, string>) => {
				const nextFlowStatePayload: ChatAgentFlowState = {
					activeFlowId: check.nextFlow.id,
					currentStateId: check.nextState.id,
					variables: finalVars,
					updatedAt: ctx.now.toISOString()
				};

				if (ctx.isSandbox) {
					currentSandboxFlowState = nextFlowStatePayload;
				} else {
					await ctx.agentFlowService.saveSessionFlowState(
						ctx.businessId,
						ctx.channel,
						ctx.customerPhone,
						nextFlowStatePayload
					);
					ctx.chatService.broadcast(ctx.businessId, {
						type: 'whatsapp:flow_state_updated',
						businessId: ctx.businessId,
						channel: ctx.channel,
						phone: ctx.customerPhone,
						flowState: {
							phone: ctx.customerPhone,
							channel: ctx.channel,
							flowId: check.nextFlow.id,
							flowName: check.nextFlow.name,
							stateId: check.nextState.id,
							stateName: check.nextState.name,
							updatedAt: nextFlowStatePayload.updatedAt,
							manualTransitions: resolveManualTransitionsForState(
								check.nextFlow,
								check.nextState,
								ctx.allFlows
							)
						}
					});
				}
			};

			const hookRes = await runStateTransitionHooks({
				fromState: resolvedFlow.state,
				toState: check.nextState,
				variables: mergedVars,
				ctx: {
					businessId: ctx.businessId,
					businessSettings: ctx.business?.settings,
					channel: ctx.channel,
					customerPhone: ctx.customerPhone,
					customerName: ctx.customerName,
					sessionChatId: ctx.sessionChatId,
					isSandbox: ctx.isSandbox,
					now: ctx.now,
					db: ctx.db,
					chatService: ctx.chatService,
					eventBus: ctx.eventBus
				},
				persistState: persistAiTransition
			});

			const finalVars = hookRes.variables;
			if (hookRes.sandboxLogs.length > 0) {
				lifecycleLogs = [...lifecycleLogs, ...hookRes.sandboxLogs];
			}

			resolvedFlow = {
				flow: check.nextFlow,
				state: check.nextState,
				variables: finalVars,
				wasReset: false
			};

			flowTransitionedTo = {
				flowId: check.nextFlow.id,
				flowName: check.nextFlow.name,
				stateId: check.nextState.id,
				stateName: check.nextState.name,
				variables: finalVars
			};

			toolResultContent = JSON.stringify({
				exito: true,
				nuevoFlujo: check.nextFlow.name,
				nuevoEstado: check.nextState.name,
				nuevoObjetivo: check.nextState.objective,
				transicionesPermitidas: formatFlowTransitionsList(resolvedFlow, ctx.allFlows),
				variables: finalVars
			});
			}
		}
	} else if (toolCall.name === 'get_catalog') {
		if (resolvedFlow?.state.catalogMode === 'none') {
			toolResultContent = JSON.stringify([]);
		} else {
			const [allSalesProducts, availabilityMap] = await Promise.all([
				ctx.orderService.listSalesProducts(ctx.businessId),
				ctx.orderService.getProductAvailabilityMap(ctx.businessId)
			]);

			const allProducts = allSalesProducts.filter((p) => p.isActive);
			const stateAllowedIds =
				resolvedFlow?.state.catalogMode === 'selected'
					? new Set(resolvedFlow.state.allowedProductIds ?? [])
					: null;

			const products = stateAllowedIds
				? allProducts.filter((p) => stateAllowedIds.has(p.id))
				: ctx.allowedProductIds
					? allProducts.filter((p) => ctx.allowedProductIds!.has(p.id))
					: allProducts;

			const catalogSummary = products.map((p) => {
				const tracksInventory = p.components.length > 0;
				const tracksDirect = hasDirectStockTracking(p);
				const avail = availabilityMap[p.id];

				let stockInmediato: number | null = null;
				let disponibilidadInmediata = 'Por encargo (sin límite de stock)';

				if (tracksInventory) {
					const shelf = avail?.shelfStock ?? getProductAvailableStock(p);
					const jit = avail?.maxProducibleNow ?? 0;
					const immediateCap = avail?.hasImmediateComponent ? jit : shelf + jit;
					stockInmediato = Math.max(0, Math.floor(immediateCap));

					if (stockInmediato <= 0) {
						disponibilidadInmediata = 'No hay disponibilidad inmediata (solo por encargo)';
					} else if (avail?.hasImmediateComponent || (shelf === 0 && jit > 0)) {
						disponibilidadInmediata = `Sí (hasta ${stockInmediato} al momento)`;
					} else if (shelf > 0 && jit > 0) {
						disponibilidadInmediata = `Sí (${shelf} en stock + hasta ${jit} al momento)`;
					} else {
						disponibilidadInmediata = `Sí (${stockInmediato} en stock)`;
					}
				} else if (tracksDirect || hasProductStockTracking(p)) {
					stockInmediato = Math.max(0, getProductAvailableStock(p));
					disponibilidadInmediata =
						stockInmediato > 0
							? `Sí (${stockInmediato} unidades en stock)`
							: 'Sin stock para entrega inmediata (solo por encargo)';
				}

				const enabledOptionGroups = (p.optionGroups ?? []).filter((g) => g.enabled !== false);
				const opciones = enabledOptionGroups.map((g) => {
					if (g.type === 'text_input') {
						return {
							grupo: g.name,
							tipo: 'campo_texto',
							obligatorio: g.required,
							...(g.placeholder ? { ejemplo: g.placeholder } : {}),
							...(g.priceDelta && g.priceDelta > 0
								? { precio_adicional: `+${ctx.currency}${g.priceDelta}` }
								: {})
						};
					}
					return {
						grupo: g.name,
						tipo: g.type === 'single_select' ? 'seleccion_unica' : 'seleccion_multiple',
						obligatorio: g.required,
						...(g.type === 'single_select'
							? { modo_precio: g.priceMode === 'override' ? 'reemplaza_precio_base' : 'suma_al_precio' }
							: {
									...(g.minSelections !== undefined ? { minimo: g.minSelections } : {}),
									...(g.maxSelections !== undefined ? { maximo: g.maxSelections } : {})
								}),
						opciones: g.options
							.filter((o) => o.isActive !== false)
							.map((o) => ({
								nombre: o.label,
								precio:
									g.type === 'single_select' && g.priceMode === 'override'
										? `${ctx.currency}${o.price}`
										: o.price > 0
											? `+${ctx.currency}${o.price}`
											: 'incluido'
							}))
					};
				});

				const hasOverrideVariant = enabledOptionGroups.some(
					(g) =>
						g.type === 'single_select' &&
						g.priceMode === 'override' &&
						g.options.some((o) => o.isActive !== false)
				);

				return {
					codigo: p.code,
					nombre: p.name,
					descripcion: p.description,
					precio: hasOverrideVariant
						? 'Según variante (mostrar todos los precios de las variantes)'
						: `${ctx.currency}${p.salePrice}`,
					stock_inmediato: stockInmediato,
					disponibilidad_inmediata: disponibilidadInmediata,
					...(opciones.length > 0 ? { opciones } : {})
				};
			});

			toolResultContent = JSON.stringify(catalogSummary);
		}
	} else if (toolCall.name === 'get_business_info') {
		toolResultContent = JSON.stringify({
			negocio: ctx.businessName,
			descripcion: ctx.business?.description || 'Venta de productos y atención al cliente',
			horarios: ctx.business?.openingHours || 'Consultar por mensaje',
			contacto: ctx.business?.whatsapp || '',
			moneda: ctx.currency,
			...(ctx.paymentInstructions ? { datosPago: ctx.paymentInstructions } : {})
		});
	} else if (toolCall.name === 'get_customer_orders') {
		const customerOrders = await ctx.db.query.orders.findMany({
			where: and(
				eq(orders.businessId, ctx.businessId),
				eq(orders.transactionId, ctx.customerPhone)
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
					const ordItems = await ctx.db.query.orderItems.findMany({
						where: eq(orderItems.orderId, ord.id)
					});
					const balance = Math.max(0, (ord.totalAmount || 0) - (ord.paidAmount || 0));
					return {
						numero: ord.orderNumber,
						estado: ORDER_STATUS_ES[ord.status] || ord.status,
						entrega: formatSmartDateTime(ord.deliveryDate),
						productos: ordItems.map((i) => `${i.quantity}x ${i.productName}`),
						total: `${ctx.currency}${(ord.totalAmount || 0).toLocaleString('es-AR')}`,
						pagado: `${ctx.currency}${(ord.paidAmount || 0).toLocaleString('es-AR')}`,
						saldoPendiente:
							ord.status === 'cancelled'
								? `${ctx.currency}0`
								: `${ctx.currency}${balance.toLocaleString('es-AR')}`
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
			const fullCatalog = (await ctx.orderService.listSalesProducts(ctx.businessId)).filter(
				(p) => p.isActive
			);
			const stateAllowedIds =
				resolvedFlow?.state.catalogMode === 'selected'
					? new Set(resolvedFlow.state.allowedProductIds ?? [])
					: null;
			const catalog =
				resolvedFlow?.state.catalogMode === 'none'
					? []
					: stateAllowedIds
						? fullCatalog.filter((p) => stateAllowedIds.has(p.id))
						: ctx.allowedProductIds
							? fullCatalog.filter((p) => ctx.allowedProductIds!.has(p.id))
							: fullCatalog;

			const sessionId = getBotDraftSessionId(ctx.channel, ctx.customerPhone);
			let currentSummary: any = null;
			let prevData: Record<string, any> = {};

			if (ctx.isSandbox) {
				prevData = {
					customerName: currentSandboxDraft?.customerName || '',
					deliveryDate: currentSandboxDraft?.deliveryDate || '',
					notes: currentSandboxDraft?.notes || '',
					lines: currentSandboxDraft?.items ?? []
				};
			} else {
				currentSummary = await ctx.draftService.getOrCreateActiveDraft(
					ctx.businessId,
					sessionId,
					`Pedido ${ctx.channelLabel} ${ctx.customerPhone}`
				);
				const existingEntry = currentSummary.draft.payload.entries.find(
					(e: any) => e.entityType === 'order'
				);
				prevData = existingEntry?.data || {};
			}

			const resolvedLines: Array<{
				salesProductId: string;
				productName: string;
				unitPrice: number;
				quantity: number;
				fulfillmentType: 'preorder' | 'immediate';
				notes?: string | null;
				configuration?: OrderItemConfiguration | null;
				missingOptions?: string[];
				customPriceLocked?: boolean;
			}> = Array.isArray(prevData.lines) ? [...prevData.lines] : [];

			const unmatchedItems: string[] = [];

			if (Array.isArray(args.items) && args.items.length > 0) {
				const prevLinesSnapshot = [...resolvedLines];
				const shouldReplaceAll = args.replace_items === true;
				if (shouldReplaceAll) {
					resolvedLines.length = 0;
				}
				for (const item of args.items) {
					const rawQuery = String(item.product_code_or_name || '').trim();
					const search = rawQuery.toLowerCase();
					if (!search) continue;

					const searchNumbers = search.match(/\d+/g) ?? [];
					const matchesNumbers = (productNameLower: string) =>
						searchNumbers.every((num) => productNameLower.includes(num));

					const found =
						catalog.find(
							(p) => p.code.toLowerCase() === search || p.name.toLowerCase().trim() === search
						) ??
						catalog.find((p) => {
							const nameLower = p.name.toLowerCase();
							if (!matchesNumbers(nameLower)) return false;
							return nameLower.includes(search) || search.includes(nameLower);
						});

					if (!found) {
						unmatchedItems.push(rawQuery);
						continue;
					}

					const rawQty = item.quantity !== undefined ? Number(item.quantity) : 1;
					const qty = Number.isFinite(rawQty) ? rawQty : 1;

					if (qty <= 0) {
						for (let idx = resolvedLines.length - 1; idx >= 0; idx--) {
							if (resolvedLines[idx].salesProductId === found.id) {
								resolvedLines.splice(idx, 1);
							}
						}
						continue;
					}

					const prevMatch = prevLinesSnapshot.find((p) => p.salesProductId === found.id);
					const itemNotes =
						typeof item.notes === 'string' && item.notes.trim()
							? item.notes.trim()
							: (prevMatch?.notes ?? null);

					// Combinar selecciones previas de la línea con las nuevas enviadas por el bot
					const mergedRawSelections: RawOptionSelectionInput[] = [];
					for (const prevSel of prevMatch?.configuration?.selections ?? []) {
						if (prevSel.type === 'text_input') {
							mergedRawSelections.push({
								groupId: prevSel.groupId,
								groupName: prevSel.groupName,
								textValue: prevSel.textValue
							});
						} else {
							mergedRawSelections.push({
								groupId: prevSel.groupId,
								groupName: prevSel.groupName,
								optionIds: (prevSel.selectedOptions ?? []).map((o) => o.optionId),
								values: (prevSel.selectedOptions ?? []).map((o) => o.label)
							});
						}
					}

					if (Array.isArray(item.options)) {
						for (const optIn of item.options) {
							if (!optIn || typeof optIn !== 'object') continue;
							const groupName = String(optIn.group || '').trim();
							if (!groupName) continue;
							const values = Array.isArray(optIn.values)
								? optIn.values.map((v: unknown) => String(v).trim()).filter(Boolean)
								: typeof optIn.value === 'string' && optIn.value.trim()
									? [optIn.value.trim()]
									: [];
							if (values.length === 0) continue;

							const existingIdx = mergedRawSelections.findIndex(
								(s) => s.groupName?.toLowerCase() === groupName.toLowerCase()
							);
							const entry: RawOptionSelectionInput = {
								groupName,
								values,
								textValue: values[0]
							};
							if (existingIdx >= 0) {
								mergedRawSelections[existingIdx] = entry;
							} else {
								mergedRawSelections.push(entry);
							}
						}
					}

					const configRes = resolveProductConfiguration(found, mergedRawSelections);
					const hasLockedCustomPrice =
						prevMatch?.customPriceLocked === true &&
						typeof prevMatch.unitPrice === 'number' &&
						Number.isFinite(prevMatch.unitPrice) &&
						prevMatch.unitPrice >= 0;

					const nextLine = {
						salesProductId: found.id,
						productName: found.name,
						unitPrice: hasLockedCustomPrice
							? prevMatch!.unitPrice
							: configRes.effectiveUnitPrice,
						quantity: qty,
						fulfillmentType: (args.delivery_date || prevData.deliveryDate
							? 'preorder'
							: 'immediate') as 'preorder' | 'immediate',
						notes: itemNotes,
						...(hasLockedCustomPrice ? { customPriceLocked: true } : {}),
						...(configRes.configuration.selections.length > 0 ||
						configRes.configuration.resolvedComponents.length > 0
							? { configuration: configRes.configuration }
							: {}),
						...(configRes.missingRequiredGroups.length > 0
							? { missingOptions: configRes.missingRequiredGroups }
							: {})
					};

					if (shouldReplaceAll) {
						resolvedLines.push(nextLine);
					} else {
						const existingIdx = resolvedLines.findIndex((l) => l.salesProductId === found.id);
						if (existingIdx >= 0) {
							resolvedLines[existingIdx] = nextLine;
						} else {
							resolvedLines.push(nextLine);
						}
					}
				}
			}

			const mergedData = {
				customerName: args.customer_name || prevData.customerName || '',
				deliveryDate: args.delivery_date || prevData.deliveryDate || '',
				notes: args.notes || prevData.notes || '',
				lines: resolvedLines
			};

			const estimatedTotal = resolvedLines.reduce(
				(acc, l) => acc + (l.unitPrice || 0) * (l.quantity || 1),
				0
			);

			const missingFields: string[] = [];
			if (resolvedLines.length === 0) missingFields.push('productos y cantidades');
			for (const l of resolvedLines) {
				if (Array.isArray(l.missingOptions) && l.missingOptions.length > 0) {
					missingFields.push(`${l.productName}: elegir ${l.missingOptions.join(', ')}`);
				}
			}
			if (!mergedData.deliveryDate) missingFields.push('fecha y horario de entrega/retiro');
			if (!mergedData.customerName) missingFields.push('nombre completo del cliente');

			const readyForPayment = missingFields.length === 0 && unmatchedItems.length === 0;
			let draftIdOut = 'sandbox-draft';

			if (ctx.isSandbox) {
				currentSandboxDraft = {
					draftId: 'sandbox-draft',
					sessionId,
					phone: ctx.customerPhone,
					channel: ctx.channel,
					customerName: mergedData.customerName,
					deliveryDate: mergedData.deliveryDate,
					notes: mergedData.notes,
					items: resolvedLines,
					estimatedTotal,
					missingFields,
					readyForPayment,
					updatedAt: ctx.now.toISOString()
				};
			} else {
				draftIdOut = currentSummary.draft.id;
				const upserted = await ctx.draftService.upsertEntry({
					businessId: ctx.businessId,
					draftId: currentSummary.draft.id,
					sessionId,
					entryId: 'order-1',
					entityType: 'order',
					action: 'create',
					data: mergedData,
					merge: false
				});

				if (ctx.sessionChatId) {
					await ctx.db
						.update(drafts)
						.set({ chatSessionId: ctx.sessionChatId })
						.where(eq(drafts.id, currentSummary.draft.id))
						.catch(() => {});
				}

				const liveDraftSummary = buildBotDraftSummaryFromRecord(
					upserted.summary.draft as any,
					ctx.channel,
					ctx.customerPhone
				);
				if (liveDraftSummary) {
					ctx.chatService.broadcast(ctx.businessId, {
						type: 'whatsapp:draft_updated',
						businessId: ctx.businessId,
						channel: ctx.channel,
						phone: ctx.customerPhone,
						draft: liveDraftSummary
					});
				}
			}

			toolResultContent = JSON.stringify({
				exito: unmatchedItems.length === 0,
				draftId: draftIdOut,
				customerName: mergedData.customerName || null,
				deliveryDate: mergedData.deliveryDate || null,
				notes: mergedData.notes || null,
				items: resolvedLines.map((l) => ({
					producto: l.productName,
					cantidad: l.quantity,
					subtotal: `${ctx.currency}${(l.unitPrice * l.quantity).toLocaleString('es-AR')}`,
					...(l.configuration?.summaryText ? { opciones: l.configuration.summaryText } : {}),
					...(l.missingOptions && l.missingOptions.length > 0
						? { opcionesFaltantes: l.missingOptions }
						: {}),
					...(l.notes ? { notas: l.notes } : {})
				})),
				...(unmatchedItems.length > 0
					? {
							unmatchedItems,
							availableProducts: catalog.map((p) => p.name)
						}
					: {}),
				estimatedTotal: `${ctx.currency}${estimatedTotal.toLocaleString('es-AR')}`,
				missingFields,
				readyForPayment,
				paymentInstructions: ctx.paymentInstructions || null
			});
		} catch (err: any) {
			toolResultContent = JSON.stringify({
				exito: false,
				error: err.message
			});
		}
	} else if (toolCall.name === 'finalize_order_draft') {
		try {
			if (ctx.isSandbox) {
				if (!currentSandboxDraft || currentSandboxDraft.items.length === 0) {
					toolResultContent = JSON.stringify({
						exito: false,
						error: 'No hay un borrador activo con productos para finalizar.'
					});
				} else {
					const totalFormatted = `${ctx.currency}${currentSandboxDraft.estimatedTotal.toLocaleString('es-AR')}`;
					const simName = currentSandboxDraft.customerName || ctx.customerName || '';
					currentSandboxDraft = null;
					toolResultContent = JSON.stringify({
						exito: true,
						simulado: true,
						mensaje: `[Simulación] Comprobante recibido${simName ? ` de ${simName}` : ''} por ${totalFormatted}. Orden registrada para confirmación humana.`
					});
				}
			} else {
				const rawPaymentNotes =
					typeof toolCall.arguments?.payment_notes === 'string'
						? toolCall.arguments.payment_notes.trim()
						: '';
				const finalized = await ctx.finalizeDraftOnPaymentProof({
					businessId: ctx.businessId,
					channel: ctx.channel,
					customerPhone: ctx.customerPhone,
					customerName: ctx.customerName,
					...(rawPaymentNotes ? { paymentNotes: rawPaymentNotes } : {})
				});
				if (finalized.orderCreated) {
					orderCreated = finalized.orderCreated;
				}
				toolResultContent = JSON.stringify({
					exito: true,
					fromDraft: finalized.fromDraft,
					orderCreated: finalized.orderCreated ?? null,
					mensaje: finalized.replyText
				});
			}
		} catch (err: any) {
			toolResultContent = JSON.stringify({
				exito: false,
				error: err.message
			});
		}
	} else if (toolCall.name === 'request_human_attention') {
		try {
			const args = toolCall.arguments || {};
			const reason = String(args.reason || 'Solicitud de atención humana').trim();
			const shouldAutoPause =
				ctx.business?.settings?.integrations?.bot?.pauseOnHumanAttention === true;
			const pauseBot = shouldAutoPause && args.pause_bot !== false;

			if (ctx.isSandbox) {
				toolResultContent = JSON.stringify({
					exito: true,
					simulado: true,
					botPaused: pauseBot,
					reason,
					mensaje: `[Simulación] Conversación derivada a atención humana (${reason}).`
				});
			} else {
				if (pauseBot) {
					await ctx.chatService.setSessionBotPaused(
						ctx.businessId,
						ctx.customerPhone,
						true,
						ctx.channel,
						{ mode: 'end_of_day' }
					);
				}
				const humanTopic =
					getEffectiveNotificationTopics(ctx.business?.settings).find(
						(t) => t.id === 'human_attention'
					) ?? DEFAULT_NOTIFICATION_TOPICS[0];

				await dispatchCustomTopicNotification({
					businessId: ctx.businessId,
					channel: ctx.channel,
					customerPhone: ctx.customerPhone,
					customerName: ctx.customerName,
					sessionChatId: ctx.sessionChatId,
					topic: humanTopic,
					message: reason,
					now: ctx.now,
					db: ctx.db,
					chatService: ctx.chatService,
					eventBus: ctx.eventBus
				});

				toolResultContent = JSON.stringify({
					exito: true,
					botPaused: pauseBot,
					reason
				});
			}
		} catch (err: any) {
			toolResultContent = JSON.stringify({
				exito: false,
				error: err.message
			});
		}
	} else if (toolCall.name === 'send_custom_notification') {
		try {
			const args = toolCall.arguments || {};
			const topicId = String(args.topic_id || '').trim();
			const summary = String(args.summary || '').trim();
			const topics = getEffectiveNotificationTopics(ctx.business?.settings);
			const topic = topics.find((t) => t.id === topicId && t.enabled && t.allowAiTrigger);

			if (!topic) {
				toolResultContent = JSON.stringify({
					exito: false,
					error: `La categoría "${topicId}" no existe o no está habilitada para disparo por IA.`
				});
			} else if (ctx.isSandbox) {
				const msg = summary || topic.name;
				lifecycleLogs.push(`[Tool] Notificar (${topic.name}): ${msg}`);
				toolResultContent = JSON.stringify({
					exito: true,
					simulado: true,
					topicId: topic.id,
					topicName: topic.name
				});
			} else {
				const cooldownKey = `${ctx.businessId}:${ctx.channel}:${ctx.customerPhone}:${topic.id}`;
				const lastSent = customNotificationCooldownMap.get(cooldownKey) ?? 0;
				const nowMs = ctx.now.getTime();
				if (nowMs - lastSent < CUSTOM_NOTIFICATION_COOLDOWN_MS) {
					toolResultContent = JSON.stringify({
						exito: true,
						deduplicated: true,
						mensaje: 'Ya se envió una alerta reciente de esta categoría en este chat.'
					});
				} else {
					customNotificationCooldownMap.set(cooldownKey, nowMs);
					await dispatchCustomTopicNotification({
						businessId: ctx.businessId,
						channel: ctx.channel,
						customerPhone: ctx.customerPhone,
						customerName: ctx.customerName,
						sessionChatId: ctx.sessionChatId,
						topic,
						message: summary || topic.name,
						now: ctx.now,
						db: ctx.db,
						chatService: ctx.chatService,
						eventBus: ctx.eventBus
					});
					toolResultContent = JSON.stringify({
						exito: true,
						topicId: topic.id,
						topicName: topic.name
					});
				}
			}
		} catch (err: any) {
			toolResultContent = JSON.stringify({
				exito: false,
				error: err.message
			});
		}
	}

	return {
		toolResultContent,
		resolvedFlow,
		sandboxFlowState: currentSandboxFlowState,
		sandboxDraft: currentSandboxDraft,
		flowTransitionedTo,
		...(lifecycleLogs.length > 0 ? { lifecycleLogs } : {}),
		orderCreated
	};
}
