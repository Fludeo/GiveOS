import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { getServices } from '#lib/server/container';
import { getDb } from '#lib/server/db';
import { businesses } from '#lib/server/db/schema';
import { getPhoneLastDigits } from '#lib/features/customers/domain/customer.entity';
import { getAllDraftEntityJsonSchemas } from '#lib/features/drafts/domain/draft-schema-registry';
import {
	DRAFT_ACTIONS,
	DRAFT_ENTITY_TYPES,
	type DraftAction,
	type DraftEntityType
} from '#lib/features/drafts/domain/draft.entity';
import type { AiTool } from '#lib/features/ai/domain/ai-provider.interface';
import {
	toAiTool,
	zodToMcpInputSchema,
	type McpExecutionContext,
	type McpToolDefinition
} from '../domain/mcp-tool.entity';
import {
	searchCandidatesBulk,
	type SearchCandidate,
	type SearchableEntityType
} from '../domain/entity-search';
import {
	AGENT_FLOW_TOOLS,
	describeBotToolsForAssistant
} from '#lib/features/ai/domain/bot-tool-registry';
import {
	hasUnpublishedFlowChanges,
	type AgentFlow,
	type AgentFlowToolId
} from '#lib/features/ai/domain/agent-flow.entity';
import {
	autoLayoutStates,
	normalizeStates,
	validateFlowGraph
} from '#lib/features/ai/domain/agent-flow-validation';
import {
	NOTIFICATION_TOPIC_COLORS,
	getEffectiveNotificationTopics,
	normalizeNotificationTopic,
	slugifyTopicName
} from '#lib/features/notifications/domain/notification-topic.entity';
import {
	getEffectiveDeliveryMethods,
	getEffectivePaymentMethods
} from '#lib/features/businesses/domain/commerce-methods.entity';
import {
	getLotSizingMode,
	isPhantomItem,
	type Item
} from '#lib/features/items/domain/item.entity';
import {
	STOCK_LOSS_REASONS,
	type StockLossReason
} from '#lib/features/items/domain/stock-loss.entity';
import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';
import type { MrpOverride } from '#lib/features/production/domain/mrp-engine';
import type { ProductionOrderStatus } from '#lib/features/production/domain/production-order.entity';

const stateLifecycleActionSchema = z.discriminatedUnion('type', [
	z.object({
		id: z.string().optional(),
		type: z.literal('notify'),
		topicId: z.string().min(1).describe('ID de la categoría de notificación (ver get_flow_building_blocks).'),
		messageTemplate: z
			.string()
			.optional()
			.describe('Plantilla opcional con variables: {{customerName}}, {{customerPhone}} o variables del flujo.'),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('pause_bot'),
		mode: z.enum(['minutes', 'end_of_day']).describe('"minutes" o "end_of_day" (23:59 del negocio).'),
		durationMinutes: z.number().int().min(1).max(240).optional().describe('Solo si mode es "minutes".'),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('resume_bot'),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('set_variables'),
		values: z.record(z.string(), z.string()).describe('Mapa clave-valor de variables a guardar en el chat.'),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('discard_draft'),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('commit_draft'),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('reset_flow'),
		enabled: z.boolean().optional()
	})
]);

const flowStateInputSchema = z.object({
	id: z
		.string()
		.min(1)
		.describe('Id único y estable del estado en snake_case (ej: "collect_order"). Las transiciones lo referencian.'),
	name: z.string().min(1).describe('Nombre visible del estado (ej: "2. Armado del pedido")'),
	mode: z
		.enum(['ai', 'static'])
		.default('ai')
		.describe('Tipo de estado: "ai" (responde el LLM con objective/tools) o "static" (mensaje fijo sin IA, 0 tokens).'),
	objective: z
		.string()
		.default('')
		.describe('Instrucción del estado (obligatorio si mode es "ai"): qué debe lograr o preguntar el bot.'),
	staticMessage: z
		.string()
		.optional()
		.describe('Mensaje fijo a responder (obligatorio si mode es "static", ej: menú con opciones 1, 2, 3).'),
	fallbackMessage: z
		.string()
		.optional()
		.describe('Opcional (si mode es "static"): mensaje cuando el cliente no coincide con ninguna opción determinista.'),
	enabled: z.boolean().default(true).describe('Si es false, el estado se deshabilita y nunca se envía al prompt.'),
	endResetMode: z
		.enum(['manual', 'timeout', 'next_day'])
		.optional()
		.describe('Modo de reinicio del estado: "manual" (se reinicia manualmente), "timeout" (tras endResetMinutes de inactividad) o "next_day" (al cambiar de día, después de las 00:00).'),
	endResetMinutes: z
		.number()
		.int()
		.min(1)
		.optional()
		.describe('Solo si endResetMode es "timeout": minutos de inactividad tras el último mensaje para reiniciar al estado inicial.'),
	catalogMode: z
		.enum(['all', 'selected', 'none'])
		.default('all')
		.describe('Productos visibles: "all" (todos los activos), "selected" (solo allowedProductIds) o "none".'),
	allowedProductIds: z
		.array(z.string())
		.default([])
		.describe('Ids de productos activos (ver get_flow_building_blocks). Solo si catalogMode es "selected".'),
	allowedTools: z
		.array(z.enum(AGENT_FLOW_TOOLS as unknown as [AgentFlowToolId, ...AgentFlowToolId[]]))
		.default([])
		.describe('Herramientas que el bot puede usar en este estado.'),
	allowImages: z
		.boolean()
		.optional()
		.describe('Si es false, rechaza imágenes en este estado sin gastar tokens (default: true).'),
	allowAudio: z
		.boolean()
		.optional()
		.describe('Si es false, rechaza audios en este estado sin gastar tokens (default: true).'),
	allowVideo: z
		.boolean()
		.optional()
		.describe('Si es false, rechaza videos en este estado sin gastar tokens (default: true).'),
	onEnter: z
		.array(stateLifecycleActionSchema)
		.optional()
		.describe('Acciones deterministas ejecutadas al entrar al estado (notificar, pausar/reanudar bot, variables, descartar borrador).'),
	onExit: z
		.array(stateLifecycleActionSchema)
		.optional()
		.describe('Acciones deterministas ejecutadas al salir del estado.'),
	onMessage: z
		.array(stateLifecycleActionSchema)
		.optional()
		.describe('Acciones deterministas ejecutadas cada vez que el cliente escribe en este estado (incluso si el bot está pausado).'),
	transitions: z
		.array(
			z.object({
				id: z.string().optional(),
				when: z
					.string()
					.default('')
					.describe('Condición en lenguaje natural para pasar al destino (opcional en modo "manual" si indicás buttonLabel).'),
				targetType: z.enum(['state', 'flow']).default('state'),
				targetId: z.string().min(1).describe('Id del estado (o del flujo si targetType es "flow").'),
				enabled: z.boolean().default(true).describe('Si es false, la transición se desactiva y no se envía al prompt.'),
				mode: z
					.enum(['ai', 'deterministic', 'manual'])
					.default('ai')
					.describe('Tipo de transición: "ai" (evaluada por el LLM), "deterministic" (sin IA: texto o multimedia) o "manual" (botón en el chat para el operador).'),
				matchType: z
					.enum(['exact', 'contains', 'regex', 'media_any', 'media_image', 'media_audio', 'media_video'])
					.default('exact')
					.describe('Solo si mode es "deterministic": por texto ("exact", "contains", "regex") o por adjunto ("media_image" para comprobantes/fotos, "media_any", "media_audio", "media_video").'),
				patterns: z
					.array(z.string().min(1))
					.optional()
					.describe('Solo si mode es "deterministic" y matchType es exact/contains/regex: textos o patrones que disparan la transición. No hace falta en matchType media_*.'),
				buttonLabel: z
					.string()
					.optional()
					.describe('Solo si mode es "manual": texto del botón que aparece al operador en el chat.'),
				replyMessage: z
					.string()
					.optional()
					.describe('Solo si mode es "manual": mensaje fijo opcional (0 tokens, soporta {{variables}} como {{nombreCliente}}, {{order_number}}, {{order_total}} y claves de inputFields) que se envía al cliente al presionar el botón.'),
				autoRespond: z
					.boolean()
					.optional()
					.describe('Solo si mode es "manual": si true (default), el bot responde automáticamente al avanzar.'),
				inputFields: z
					.array(
						z.object({
							key: z.string().min(1).describe('Clave de variable (ej. "precio_cotizado").'),
							label: z.string().min(1).describe('Etiqueta visible del campo en el modal.'),
							placeholder: z.string().optional(),
							required: z.boolean().optional(),
							applyToDraftUnitPrice: z
								.boolean()
								.optional()
								.describe('Si true, aplica este valor numérico como precio unitario del borrador.')
						})
					)
					.optional()
					.describe('Solo si mode es "manual": campos que completa el operador al presionar el botón.'),
				actions: z
					.array(stateLifecycleActionSchema)
					.optional()
					.describe('Solo si mode es "manual": acciones programáticas (0 tokens) ejecutadas al presionar el botón (ej. commit_draft, discard_draft, resume_bot, pause_bot, set_variables, notify).'),
				groupId: z
					.string()
					.optional()
					.describe(
						'Opcional: id compartido (snake_case) para agrupar en un solo bloque visual varias transiciones con la misma condición y destino.'
					)
			})
		)
		.default([])
		.describe('Salidas del estado. Deben apuntar a estados existentes del mismo flujo.')
});

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
	const parsed = schema.safeParse(value ?? {});
	if (!parsed.success) {
		throw new Error(
			'Argumentos inválidos: ' +
				parsed.error.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`).join('; ')
		);
	}
	return parsed.data;
}

function summarizeFlow(flow: AgentFlow) {
	return {
		id: flow.id,
		name: flow.name,
		description: flow.description,
		isDefault: flow.isDefault,
		isActive: flow.isActive,
		initialStateId: flow.initialStateId,
		statesCount: flow.states.length,
		hasUnpublishedChanges: hasUnpublishedFlowChanges(flow)
	};
}

async function buildFlowValidationContext(businessId: string, excludeFlowId?: string) {
	const { orderService, agentFlowService } = getServices();
	const db = getDb();
	const [products, flows, biz] = await Promise.all([
		orderService.listSalesProducts(businessId),
		agentFlowService.listFlows(businessId),
		db.query.businesses.findFirst({
			where: eq(businesses.id, businessId),
			columns: { settings: true }
		})
	]);
	const notificationTopics = getEffectiveNotificationTopics(biz?.settings);
	const deliveryMethods = getEffectiveDeliveryMethods(biz?.settings);
	const paymentMethods = getEffectivePaymentMethods(biz?.settings);
	return {
		activeProducts: products.filter((p) => p.isActive),
		flows,
		notificationTopics,
		deliveryMethods,
		paymentMethods,
		ctx: {
			activeProductIds: new Set(products.filter((p) => p.isActive).map((p) => p.id)),
			otherFlowIds: new Set(flows.filter((f) => f.id !== excludeFlowId).map((f) => f.id)),
			notificationTopics
		}
	};
}

function throwIfInvalid(errors: string[]) {
	if (errors.length > 0) {
		throw new Error(
			`El flujo tiene ${errors.length} error(es). Corrígelos y vuelve a intentar:\n- ` +
				errors.join('\n- ')
		);
	}
}

function parseTargetDate(raw: string | undefined, endOfDay = true): Date {
	if (!raw || !raw.trim()) {
		const now = new Date();
		if (endOfDay) {
			now.setHours(23, 59, 59, 999);
		}
		return now;
	}
	const trimmed = raw.trim();
	const candidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
		? new Date(`${trimmed}T${endOfDay ? '23:59:59' : '12:00:00'}`)
		: new Date(trimmed);
	if (Number.isNaN(candidate.getTime())) {
		throw new Error(`Fecha inválida: "${raw}". Usa formato YYYY-MM-DD.`);
	}
	return candidate;
}

function resolveItemByRef(items: Item[], ref: string): Item {
	const needle = ref.trim().toLowerCase();
	const exact = items.find(
		(i) =>
			i.id.toLowerCase() === needle ||
			i.code.toLowerCase() === needle ||
			i.name.trim().toLowerCase() === needle
	);
	if (exact) return exact;

	const [search] = searchCandidatesBulk(
		[ref],
		items.map((i) => ({ id: i.id, entityType: 'item' as const, code: i.code, name: i.name })),
		3
	);
	const suggestions =
		search?.matches?.map((m) => `"${m.name}" (${m.code})`).join(', ') || 'ninguno parecido';
	throw new Error(`No se encontró el artículo "${ref}". Coincidencias cercanas: ${suggestions}.`);
}

function resolveProductByRef(products: SalesProductWithItems[], ref: string): SalesProductWithItems {
	const needle = ref.trim().toLowerCase();
	const exact = products.find(
		(p) =>
			p.id.toLowerCase() === needle ||
			p.code.toLowerCase() === needle ||
			p.name.trim().toLowerCase() === needle
	);
	if (exact) return exact;

	const [search] = searchCandidatesBulk(
		[ref],
		products.map((p) => ({
			id: p.id,
			entityType: 'sales_product' as const,
			code: p.code,
			name: p.name
		})),
		3
	);
	const suggestions =
		search?.matches?.map((m) => `"${m.name}" (${m.code})`).join(', ') || 'ninguno parecido';
	throw new Error(`No se encontró el producto "${ref}". Coincidencias cercanas: ${suggestions}.`);
}

const mrpPlanInputSchema = z.object({
	targetDate: z
		.string()
		.optional()
		.describe('Fecha objetivo YYYY-MM-DD (por defecto hoy al final del día).'),
	ephemeralForecast: z
		.array(
			z.object({
				productRef: z
					.string()
					.min(1)
					.describe('ID, código (ej. PRD-001) o nombre exacto del producto de venta'),
				quantity: z.number().positive().describe('Cantidad estimada adicional a producir/vender')
			})
		)
		.optional()
		.describe('Forecast efímero adicional por producto (no se guarda en base de datos).'),
	includeZeroDemandMinStock: z
		.boolean()
		.optional()
		.describe('Si true, repone artículos bajo su stock mínimo aunque no tengan demanda hoy.'),
	overrides: z
		.array(
			z.object({
				itemRef: z.string().min(1).describe('ID, código o nombre exacto del artículo'),
				quantity: z
					.number()
					.min(0)
					.nullable()
					.optional()
					.describe('Pisa la cantidad sugerida (ej. fabricar exacto en lugar de tanda completa).'),
				mode: z
					.enum(['buy', 'make'])
					.optional()
					.describe('Solo para artículos "both": alterna entre comprar ("buy") o producir ("make").')
			})
		)
		.optional()
		.describe('Ajustes manuales indexados por artículo; recalculan toda la rama descendente.')
});

async function resolveMrpParams(
	businessId: string,
	input: z.infer<typeof mrpPlanInputSchema>
) {
	const { itemService, orderService } = getServices();
	const targetDate = parseTargetDate(input.targetDate, true);
	const [items, products] = await Promise.all([
		input.overrides && input.overrides.length > 0
			? itemService.listItems(businessId)
			: Promise.resolve([]),
		input.ephemeralForecast && input.ephemeralForecast.length > 0
			? orderService.listSalesProducts(businessId)
			: Promise.resolve([])
	]);

	const ephemeralForecast: Record<string, number> = {};
	for (const entry of input.ephemeralForecast ?? []) {
		const product = resolveProductByRef(products, entry.productRef);
		ephemeralForecast[product.id] = (ephemeralForecast[product.id] ?? 0) + entry.quantity;
	}

	const overrides: Record<string, MrpOverride> = {};
	for (const ov of input.overrides ?? []) {
		const item = resolveItemByRef(items, ov.itemRef);
		overrides[item.id] = {
			...(ov.quantity !== undefined ? { quantity: ov.quantity } : {}),
			...(ov.mode !== undefined ? { mode: ov.mode } : {})
		};
	}

	return {
		targetDate,
		ephemeralForecast,
		includeZeroDemandMinStock: Boolean(input.includeZeroDemandMinStock),
		overrides
	};
}

const singleEntryInputSchema = z.object({
	entryId: z
		.string()
		.optional()
		.describe(
			'Identificador o alias simbólico en el borrador (ej: "item:harina", "item:bizcochuelo"). Si ya existe ese entryId en el borrador, se actualizan/fusionan sus campos.'
		),
	entityType: z
		.enum(DRAFT_ENTITY_TYPES)
		.describe(
			'Tipo de entidad a modificar en el borrador: "item" (insumo o elaboración), "recipe_line" (ingrediente de receta), "sales_product" (producto de venta en catálogo) u "order" (pedido por encargo o venta directa en mostrador)'
		),
	action: z
		.enum(DRAFT_ACTIONS)
		.default('create')
		.describe('Acción a realizar al confirmar el borrador: "create", "update" o "delete"'),
	targetId: z
		.string()
		.optional()
		.describe(
			'ID, código o nombre de la entidad existente en la base de datos cuando action es "update" o "delete"'
		),
	data: z
		.record(z.string(), z.any())
		.default({})
		.describe(
			'Objeto con los campos de la entidad (pueden ser parciales mientras se conversa con el usuario; el sistema validará contra el schema de Zod e informará qué campos faltan)'
		)
});

export class McpRegistryService {
	private readonly tools: McpToolDefinition<any>[] = [
		{
			name: 'get_tenant_info',
			description:
				'Devuelve la información del negocio (tenant) al que está conectado actualmente el agente MCP: ID, nombre comercial, descripción, moneda y horarios.',
			schema: z.object({}),
			execute: async (ctx) => {
				const db = getDb();
				const business = await db.query.businesses.findFirst({
					where: eq(businesses.id, ctx.businessId)
				});
				if (!business) {
					throw new Error('Negocio no encontrado.');
				}
				return {
					businessId: business.id,
					name: business.name,
					description: business.description,
					whatsapp: business.whatsapp,
					currencySymbol: business.settings?.currencySymbol || '$',
					openingHours: business.openingHours
				};
			}
		},
		{
			name: 'get_entity_schemas',
			description:
				'Devuelve los JSON Schemas (inferidos automáticamente desde Zod con sus descripciones .describe()) de las entidades soportadas por el borrador ("item", "recipe_line", "sales_product", "order"). Úsalo para conocer exactamente qué campos requiere cada entidad.',
			schema: z.object({
				entityType: z
					.enum(DRAFT_ENTITY_TYPES)
					.optional()
					.describe('Si se especifica, devuelve únicamente el schema de ese tipo de entidad')
			}),
			execute: async (_ctx, args) => {
				const allSchemas = getAllDraftEntityJsonSchemas();
				if (args?.entityType && allSchemas[args.entityType as DraftEntityType]) {
					return {
						entityType: args.entityType,
						schemas: allSchemas[args.entityType as DraftEntityType]
					};
				}
				return { schemas: allSchemas };
			}
		},
		{
			name: 'search_entities',
			description:
				'Busca en lote (bulk) entidades existentes en el negocio por nombre, código o término parcial con tolerancia a errores de tipeo y tildes. Úsala SIEMPRE antes de crear un pedido, vincular ingredientes/componentes, o actualizar/eliminar cualquier entidad para verificar que exista y obtener su código/nombre exacto.',
			schema: z.object({
				queries: z
					.array(z.string().min(1))
					.min(1)
					.max(20)
					.describe(
						'Lista de uno o varios nombres/códigos a buscar en una sola llamada (ej: ["torta choco", "harina", "azucar"])'
					),
				entityTypes: z
					.array(z.enum(['item', 'sales_product', 'order', 'customer']))
					.optional()
					.describe(
						'Tipos donde buscar: "sales_product" (catálogo de venta), "item" (insumos y recetas/elaboraciones), "order" (órdenes), "customer" (clientes por nombre, código o cifras del teléfono). Si se omite, busca en "sales_product" e "item".'
					),
				limitPerQuery: z
					.number()
					.int()
					.min(1)
					.max(10)
					.default(5)
					.describe('Cantidad máxima de coincidencias parecidas a devolver por cada término buscado')
			}),
			execute: async (ctx, args) => {
				const { itemService, orderService, customerService } = getServices();
				const queries: string[] = Array.isArray(args?.queries) ? args.queries : [];
				const requestedTypes: SearchableEntityType[] =
					Array.isArray(args?.entityTypes) && args.entityTypes.length > 0
						? args.entityTypes
						: ['sales_product', 'item'];
				const limitPerQuery = Number(args?.limitPerQuery ?? 5);

				const candidates: SearchCandidate[] = [];

				const [items, salesProducts, orders, customers] = await Promise.all([
					requestedTypes.includes('item') ? itemService.listItems(ctx.businessId) : Promise.resolve([]),
					requestedTypes.includes('sales_product')
						? orderService.listSalesProducts(ctx.businessId)
						: Promise.resolve([]),
					requestedTypes.includes('order') ? orderService.listOrders(ctx.businessId) : Promise.resolve([]),
					requestedTypes.includes('customer')
						? customerService.listCustomers(ctx.businessId)
						: Promise.resolve([])
				]);

				for (const item of items) {
					candidates.push({
						id: item.id,
						entityType: 'item',
						code: item.code,
						name: item.name,
						meta: {
							replenishmentMode: item.replenishmentMode,
							baseUnit: item.baseUnit,
							currentStock: item.currentStock,
							minStock: item.minStock,
							lotSizingMode: getLotSizingMode(item),
							isPhantom: isPhantomItem(item)
						}
					});
				}

				for (const prod of salesProducts) {
					if (!prod.isActive) continue;
					const activeGroups = (prod.optionGroups ?? [])
						.filter((g) => g.enabled !== false)
						.map((g) => ({
							id: g.id,
							name: g.name,
							type: g.type,
							required: g.required,
							...(g.type === 'single_select'
								? { priceMode: g.priceMode, stockMode: g.stockMode }
								: {}),
							...(g.type !== 'text_input'
								? {
										options: g.options
											.filter((o) => o.isActive !== false)
											.map((o) => ({
												id: o.id,
												label: o.label,
												price: o.price,
												...(o.directCost != null ? { directCost: o.directCost } : {})
											}))
									}
								: {})
						}));
					candidates.push({
						id: prod.id,
						entityType: 'sales_product',
						code: prod.code,
						name: prod.name,
						meta: {
							salePrice: prod.salePrice,
							...(prod.directCost != null ? { directCost: prod.directCost } : {}),
							hasStockTracking: prod.components.length > 0 || prod.directStock != null,
							...(activeGroups.length > 0 ? { optionGroups: activeGroups } : {})
						}
					});
				}

				for (const order of orders.slice(0, 50)) {
					candidates.push({
						id: order.id,
						entityType: 'order',
						code: order.orderNumber,
						name: `${order.orderNumber} ${order.customerName}`,
						meta: {
							customerName: order.customerName,
							status: order.status,
							totalAmount: order.totalAmount
						}
					});
				}

				for (const cust of customers) {
					candidates.push({
						id: cust.id,
						entityType: 'customer',
						code: cust.code,
						name: cust.name,
						meta: {
							phone: cust.phone,
							phoneNormalized: cust.phoneNormalized,
							phoneLast4: getPhoneLastDigits(cust.phone, 4)
						}
					});
				}

				const results = searchCandidatesBulk(queries, candidates, limitPerQuery);
				return {
					searchedTypes: requestedTypes,
					results
				};
			}
		},
		{
			name: 'list_existing_entities',
			description:
				'Consulta los registros actuales en la base de datos del negocio (artículos de inventario, productos de venta, órdenes, clientes u órdenes de producción).',
			schema: z.object({
				category: z
					.enum(['items', 'sales_products', 'orders', 'customers', 'production_orders', 'all'])
					.default('all')
					.describe('Categoría de datos existentes a consultar en el negocio actual'),
				limit: z
					.number()
					.int()
					.min(1)
					.max(50)
					.default(15)
					.describe('Máximo de registros por categoría (para buscar uno puntual usa search_entities)')
			}),
			execute: async (ctx, args) => {
				const { itemService, orderService, customerService, productionOrderService } = getServices();
				const category = args?.category || 'all';
				const limit = Math.min(50, Math.max(1, Number(args?.limit ?? 15)));
				const result: Record<string, any> = {};

				if (category === 'items' || category === 'all') {
					const items = await itemService.listItems(ctx.businessId);
					result.itemsTotal = items.length;
					result.items = items.slice(0, limit).map((i) => ({
						id: i.id,
						code: i.code,
						name: i.name,
						replenishmentMode: i.replenishmentMode,
						baseUnit: i.baseUnit,
						referenceCost: i.referenceCost,
						purchaseQuantity: i.purchaseQuantity,
						yieldQuantity: i.yieldQuantity,
						currentStock: i.currentStock,
						minStock: i.minStock,
						lotSizingMode: getLotSizingMode(i),
						batchStep: i.recipeConfig?.batchStep ?? null,
						minBatchQuantity: i.recipeConfig?.minBatchQuantity ?? null,
						isPhantom: isPhantomItem(i)
					}));
				}

				if (category === 'sales_products' || category === 'all') {
					const products = await orderService.listSalesProducts(ctx.businessId);
					result.salesProductsTotal = products.length;
					result.salesProducts = products.slice(0, limit).map((p) => ({
						id: p.id,
						code: p.code,
						name: p.name,
						salePrice: p.salePrice,
						directCost: p.directCost ?? null,
						directStock: p.directStock ?? null,
						isActive: p.isActive,
						optionGroups: p.optionGroups ?? [],
						components: p.components.map((c) => ({
							itemId: c.itemId,
							itemName: c.item?.name,
							quantity: c.quantity
						}))
					}));
				}

				if (category === 'orders' || category === 'all') {
					const orders = await orderService.listOrders(ctx.businessId);
					result.ordersTotal = orders.length;
					result.orders = orders.slice(0, limit).map((o) => ({
						id: o.id,
						orderNumber: o.orderNumber,
						customerName: o.customerName,
						customerPhone: o.customerPhone ?? null,
						status: o.status,
						paymentStatus: o.paymentStatus,
						totalAmount: o.totalAmount
					}));
				}

				if (category === 'customers' || category === 'all') {
					const customers = await customerService.listCustomers(ctx.businessId);
					result.customersTotal = customers.length;
					result.customers = customers.slice(0, limit).map((c) => ({
						id: c.id,
						code: c.code,
						name: c.name,
						phone: c.phone,
						phoneLast4: getPhoneLastDigits(c.phone, 4)
					}));
				}

				if (category === 'production_orders' || category === 'all') {
					const productionOrders = await productionOrderService.listProductionOrdersWithReadiness(
						ctx.businessId
					);
					result.productionOrdersTotal = productionOrders.length;
					result.productionOrders = productionOrders.slice(0, limit).map((po) => ({
						id: po.id,
						itemId: po.itemId,
						itemCode: po.item?.code ?? null,
						itemName: po.item?.name ?? null,
						baseUnit: po.item?.baseUnit ?? null,
						plannedQuantity: po.plannedQuantity,
						producedQuantity: po.producedQuantity,
						status: po.status,
						source: po.source,
						bomDepth: po.bomDepth,
						readiness: po.readiness,
						scheduledFor: po.scheduledFor,
						planningBatchId: po.planningBatchId,
						parentProductionOrderId: po.parentProductionOrderId
					}));
				}

				return result;
			}
		},
		{
			name: 'get_draft_status',
			description:
				'Obtiene el estado actual del Borrador (JSONB) activo del negocio, incluyendo todas las entradas cargadas hasta el momento, cuáles están listas y qué campos faltan completar según los schemas de Zod.',
			schema: z.object({}),
			execute: async (ctx) => {
				const { draftService } = getServices();
				const summary = await draftService.getOrCreateActiveDraft(
					ctx.businessId,
					ctx.sessionId
				);
				return {
					draftId: summary.draft.id,
					readyToCommit: summary.readyToCommit,
					totalEntries: summary.totalEntries,
					validEntriesCount: summary.validEntriesCount,
					invalidEntriesCount: summary.invalidEntriesCount,
					entries: summary.draft.payload.entries,
					pendingQuestionsForUser: summary.pendingQuestionsSummary
				};
			}
		},
		{
			name: 'upsert_draft_entry',
			description:
				'Agrega o actualiza una o varias entradas en el Borrador (JSONB) sin impactar todavía la base de datos final. Permite guardar datos parciales (ej: primero el nombre del insumo o pedido, y luego sus costos o cantidades) y devuelve automáticamente qué campos faltan preguntar al usuario según el schema de Zod.',
			schema: z.object({
				entryId: singleEntryInputSchema.shape.entryId,
				entityType: singleEntryInputSchema.shape.entityType.optional(),
				action: singleEntryInputSchema.shape.action.optional(),
				targetId: singleEntryInputSchema.shape.targetId,
				data: singleEntryInputSchema.shape.data.optional(),
				entries: z
					.array(singleEntryInputSchema)
					.optional()
					.describe(
						'Opcional: lista de múltiples entradas para agregar o actualizar en lote dentro del borrador en una sola llamada'
					)
			}),
			execute: async (ctx, args) => {
				const { draftService } = getServices();

				const batch: Array<z.infer<typeof singleEntryInputSchema>> = [];
				if (Array.isArray(args?.entries) && args.entries.length > 0) {
					batch.push(...args.entries);
				} else if (args?.entityType) {
					batch.push({
						entryId: args.entryId,
						entityType: args.entityType as DraftEntityType,
						action: (args.action as DraftAction) || 'create',
						targetId: args.targetId,
						data: args.data || {}
					});
				} else {
					throw new Error(
						'Debes proporcionar "entityType" y "data", o bien un arreglo "entries" con las entidades a guardar en el borrador.'
					);
				}

				let latestSummary = await draftService.getOrCreateActiveDraft(
					ctx.businessId,
					ctx.sessionId
				);
				const updatedEntries = [];

				for (const item of batch) {
					const res = await draftService.upsertEntry({
						businessId: ctx.businessId,
						sessionId: ctx.sessionId,
						entryId: item.entryId,
						entityType: item.entityType,
						action: item.action ?? 'create',
						targetId: item.targetId,
						data: item.data ?? {},
						merge: true
					});
					latestSummary = res.summary;
					updatedEntries.push(res.entry);
				}

				return {
					savedInDraft: true,
					updatedEntriesCount: updatedEntries.length,
					readyToCommit: latestSummary.readyToCommit,
					totalEntries: latestSummary.totalEntries,
					validEntriesCount: latestSummary.validEntriesCount,
					invalidEntriesCount: latestSummary.invalidEntriesCount,
					entries: latestSummary.draft.payload.entries,
					pendingQuestionsForUser: latestSummary.pendingQuestionsSummary,
					agentInstruction: latestSummary.readyToCommit
						? 'Todos los datos del borrador están completos y válidos según los schemas de Zod. Muéstrale un resumen al usuario y pregúntale si desea confirmar el borrador (o ejecuta commit_draft si ya te dio la orden de confirmarlo).'
						: 'Se guardó el avance en el borrador. Revisa "pendingQuestionsForUser" y pregúntale ordenadamente al usuario por los campos faltantes antes de confirmar.'
				};
			}
		},
		{
			name: 'remove_draft_entry',
			description:
				'Elimina una entrada específica del borrador activo por su entryId, o vacía por completo el borrador si clearAll es true.',
			schema: z.object({
				entryId: z
					.string()
					.optional()
					.describe('Identificador de la entrada a quitar del borrador (ej: "item:harina")'),
				clearAll: z
					.boolean()
					.default(false)
					.describe('Si es true, vacía todas las entradas del borrador activo')
			}),
			execute: async (ctx, args) => {
				const { draftService } = getServices();
				if (args?.clearAll) {
					const summary = await draftService.clearDraft(
						ctx.businessId,
						undefined,
						ctx.sessionId
					);
					return {
						cleared: true,
						totalEntries: summary.totalEntries
					};
				}
				if (!args?.entryId) {
					throw new Error('Debes indicar "entryId" o "clearAll: true".');
				}
				const summary = await draftService.removeEntry(
					ctx.businessId,
					args.entryId,
					undefined,
					ctx.sessionId
				);
				return {
					removedEntryId: args.entryId,
					readyToCommit: summary.readyToCommit,
					totalEntries: summary.totalEntries,
					entries: summary.draft.payload.entries
				};
			}
		},
		{
			name: 'commit_draft',
			description:
				'Confirma el borrador activo e impacta todas sus creaciones, actualizaciones y eliminaciones en las tablas reales de la base de datos (insumos, recetas, productos de venta y pedidos). Solo funciona si todas las entradas del borrador cumplen con los schemas de Zod (readyToCommit = true).',
			schema: z.object({}),
			execute: async (ctx) => {
				const { draftService } = getServices();
				const commitResult = await draftService.commitDraft(
					ctx.businessId,
					undefined,
					ctx.sessionId
				);
				return {
					committed: true,
					result: commitResult
				};
			}
		},
		{
			name: 'get_flow_building_blocks',
			description:
				'Devuelve todo lo necesario para diseñar un flujo del bot de ventas: herramientas disponibles para los estados (id, etiqueta, descripción), modos de catálogo, modos de transición, acciones de ciclo de vida, productos activos, otros flujos existentes y reglas de validación. Llámala SIEMPRE antes de create_flow.',
			schema: z.object({}),
			execute: async (ctx) => {
				const { activeProducts, flows, notificationTopics, deliveryMethods, paymentMethods } =
					await buildFlowValidationContext(ctx.businessId);
				return {
					tools: describeBotToolsForAssistant(),
					notificationTopics: notificationTopics.map((t) => ({
						id: t.id,
						name: t.name,
						color: t.color,
						priority: t.priority,
						allowAiTrigger: Boolean(t.allowAiTrigger),
						enabled: t.enabled
					})),
					deliveryMethods: deliveryMethods.map((m) => ({
						id: m.id,
						type: m.type,
						name: m.name,
						enabled: m.enabled,
						costMode: m.costMode,
						requiresAddress: m.requiresAddress
					})),
					paymentMethods: paymentMethods.map((m) => ({
						id: m.id,
						type: m.type,
						name: m.name,
						enabled: m.enabled,
						confirmationMode: m.confirmationMode
					})),
					transitionModes: {
						ai: 'Evaluada por el LLM según la condición (when).',
						deterministic:
							'Evaluada sin IA (0 tokens) antes del LLM: por texto (exact, contains, regex) o por adjunto (media_image, media_any, media_audio, media_video).',
						manual:
							'Botón en el chat para que el operador avance manualmente (admite buttonLabel, autoRespond e inputFields con applyToDraftUnitPrice).'
					},
					deterministicMatchTypes: ['exact', 'contains', 'regex', 'media_image', 'media_any', 'media_audio', 'media_video'],
					lifecycleActionTypes: {
						notify: 'Dispara una notificación custom (topicId, messageTemplate con {{customerName}}, {{customerPhone}} o variables del flujo).',
						pause_bot: 'Pausa el bot en el chat (mode: "minutes" con durationMinutes, o "end_of_day" hasta 23:59).',
						resume_bot: 'Reanuda el bot automático en el chat.',
						set_variables: 'Guarda variables clave-valor en la sesión.',
						discard_draft: 'Descarta el borrador de pedido activo sin pausar el bot.'
					},
					catalogModes: {
						all: 'El bot ve todos los productos activos.',
						selected: 'El bot solo ve los productos de allowedProductIds.',
						none: 'El bot no ve productos en este estado.'
					},
					activeProducts: activeProducts.map((p) => ({ id: p.id, code: p.code, name: p.name })),
					existingFlows: flows.map(summarizeFlow),
					rules: [
						'initialStateId debe ser el id de un estado habilitado.',
						'Cada transición necesita una condición (when) —o buttonLabel si es mode "manual"— y debe apuntar a un estado existente y habilitado.',
						'Todos los estados habilitados deben ser alcanzables desde el estado inicial.',
						'catalogMode "selected" requiere al menos un producto activo en allowedProductIds.',
						'Cada estado necesita un objective claro (si mode es "ai") o staticMessage (si mode es "static"). No menciones estados internos al cliente.',
						'No repitas bloques de transición: si 2 o más estados comparten la misma condición (when) hacia el mismo destino, usá el mismo groupId (snake_case).',
						'Mantené 1 objetivo claro por estado (idealmente 4–6 estados) y condiciones (when) mutuamente excluyentes dentro de un mismo estado.',
						'Principio de mínimo privilegio: asigná cada herramienta en allowedTools solo al estado donde corresponde y usá catalogMode "none" cuando el estado no necesite ver productos.',
						'Flujo determinista recomendado (0 tokens): usá transiciones mode "deterministic" con matchType "media_image" (o "media_any") + estado destino mode "static" + onEnter [notify, pause_bot] para comprobantes de pago o derivaciones garantizadas. Para menús simples usá exact/contains/regex.',
						'Los borradores de pedido no caducan solos por tiempo: usá la acción discard_draft en onEnter si querés limpiar un borrador al reiniciar o cancelar.',
						'create_flow y update_flow guardan el flujo en el borrador activo; al confirmarse con commit_draft queda inactivo hasta publish_flow.'
					]
				};
			}
		},
		{
			name: 'upsert_notification_topic',
			description:
				'Crea o actualiza una categoría de notificación personalizada del negocio para usarla en onEnter/onExit o con la herramienta send_custom_notification.',
			schema: z.object({
				id: z.string().optional().describe('ID existente si deseas actualizar una categoría.'),
				name: z.string().min(1).describe('Nombre visible de la categoría (ej. "Mayoristas", "Presupuesto personalizado").'),
				color: z
					.enum(NOTIFICATION_TOPIC_COLORS)
					.default('indigo')
					.describe('Color semántico de la categoría.'),
				priority: z
					.enum(['normal', 'high'])
					.default('normal')
					.describe('"high" reproduce alerta sonora en el panel además de Web Push.'),
				description: z
					.string()
					.optional()
					.describe('Descripción corta usada por la IA si allowAiTrigger es true.'),
				allowAiTrigger: z
					.boolean()
					.default(false)
					.describe('Si es true, la IA puede disparar esta categoría libremente con send_custom_notification.'),
				enabled: z.boolean().default(true)
			}),
			execute: async (ctx, args) => {
				const parsed = parseOrThrow(
					z.object({
						id: z.string().optional(),
						name: z.string().min(1),
						color: z.enum(NOTIFICATION_TOPIC_COLORS).default('indigo'),
						priority: z.enum(['normal', 'high']).default('normal'),
						description: z.string().optional(),
						allowAiTrigger: z.boolean().default(false),
						enabled: z.boolean().default(true)
					}),
					args
				);
				const db = getDb();
				const existingBiz = await db.query.businesses.findFirst({
					where: eq(businesses.id, ctx.businessId)
				});
				if (!existingBiz) {
					throw new Error('Negocio no encontrado.');
				}
				const currentTopics = getEffectiveNotificationTopics(existingBiz.settings);
				const baseSlug = slugifyTopicName(parsed.name) || `topic-${Date.now()}`;
				const targetId = parsed.id?.trim() || baseSlug;
				const existingIdx = currentTopics.findIndex((t) => t.id === targetId);
				let finalId = targetId;
				if (existingIdx === -1 && currentTopics.some((t) => t.id === finalId)) {
					let suffix = 2;
					while (currentTopics.some((t) => t.id === `${baseSlug}-${suffix}`)) suffix++;
					finalId = `${baseSlug}-${suffix}`;
				}
				const normalized = normalizeNotificationTopic({
					id: finalId,
					slug: baseSlug,
					name: parsed.name,
					color: parsed.color,
					priority: parsed.priority,
					description: parsed.description,
					allowAiTrigger: parsed.allowAiTrigger,
					enabled: parsed.enabled
				});
				if (!normalized) {
					throw new Error('No se pudo normalizar la categoría.');
				}
				const nextTopics =
					existingIdx >= 0
						? currentTopics.map((t, idx) => (idx === existingIdx ? normalized : t))
						: [...currentTopics, normalized];
				await db
					.update(businesses)
					.set({
						settings: {
							...(existingBiz.settings || {}),
							notificationTopics: nextTopics
						}
					})
					.where(eq(businesses.id, ctx.businessId));
				return {
					topic: normalized,
					topics: nextTopics
				};
			}
		},
		{
			name: 'list_flows',
			description: 'Lista los flujos del bot del negocio con su estado (activo, por defecto, cambios sin publicar).',
			schema: z.object({}),
			execute: async (ctx) => {
				const { agentFlowService } = getServices();
				const flows = await agentFlowService.listFlows(ctx.businessId);
				return { flows: flows.map(summarizeFlow) };
			}
		},
		{
			name: 'get_flow',
			description:
				'Devuelve un flujo completo (borrador y estados con sus transiciones) y sus advertencias de validación.',
			schema: z.object({ flowId: z.string().min(1) }),
			execute: async (ctx, args) => {
				const { flowId } = parseOrThrow(z.object({ flowId: z.string().min(1) }), args);
				const { agentFlowService } = getServices();
				const flow = await agentFlowService.getFlowById(ctx.businessId, flowId);
				if (!flow) throw new Error('Flujo no encontrado.');
				const { ctx: vctx } = await buildFlowValidationContext(ctx.businessId, flow.id);
				return {
					...summarizeFlow(flow),
					states: flow.states,
					validation: validateFlowGraph(flow.states, flow.initialStateId, vctx)
				};
			}
		},
		{
			name: 'create_flow',
			description:
				'Valida y guarda en el BORRADOR ACTIVO un flujo completo del bot (estados, herramientas, productos y transiciones conectadas) para que el usuario revise sus estados y transiciones antes de confirmarlo con commit_draft. Si hay errores de validación no se guarda nada y se devuelve el detalle para corregir.',
			schema: z.object({
				name: z.string().min(1).describe('Nombre del flujo'),
				description: z.string().optional(),
				initialStateId: z.string().min(1).describe('Id del estado por el que empieza la conversación'),
				states: z.array(flowStateInputSchema).min(1)
			}),
			execute: async (ctx, args) => {
				const input = parseOrThrow(
					z.object({
						name: z.string().min(1),
						description: z.string().optional(),
						initialStateId: z.string().min(1),
						states: z.array(flowStateInputSchema).min(1)
					}),
					args
				);
				const { draftService } = getServices();
				const { ctx: vctx } = await buildFlowValidationContext(ctx.businessId);
				const states = autoLayoutStates(normalizeStates(input.states), input.initialStateId);
				const { errors, warnings } = validateFlowGraph(states, input.initialStateId, vctx);
				throwIfInvalid(errors);
				const { entry, summary } = await draftService.upsertEntry({
					businessId: ctx.businessId,
					sessionId: ctx.sessionId,
					entityType: 'agent_flow',
					action: 'create',
					data: {
						name: input.name,
						description: input.description ?? null,
						initialStateId: input.initialStateId,
						states
					},
					merge: false
				});
				const transitionsCount = states.reduce((acc, s) => acc + s.transitions.length, 0);
				return {
					savedInDraft: true,
					entryId: entry.entryId,
					flowPreview: {
						name: input.name,
						initialStateId: input.initialStateId,
						statesCount: states.length,
						transitionsCount
					},
					readyToCommit: summary.readyToCommit,
					warnings,
					nextStep:
						'El flujo quedó en el borrador activo mostrando sus estados y transiciones. Pedile confirmación al usuario para ejecutar commit_draft (o que toque "Confirmar todo").'
				};
			}
		},
		{
			name: 'update_flow',
			description:
				'Valida y guarda en el BORRADOR ACTIVO la actualización de un flujo existente para que el usuario revise los estados y transiciones antes de confirmar con commit_draft. Para ahorrar tokens, preferí enviar solo el delta con upsertStates y/o removeStateIds (se fusiona sobre el borrador o flujo actual). Si enviás states reemplaza todos los estados.',
			schema: z.object({
				flowId: z.string().min(1),
				name: z.string().min(1).optional(),
				description: z.string().optional(),
				initialStateId: z.string().min(1).optional(),
				upsertStates: z
					.array(flowStateInputSchema)
					.min(1)
					.optional()
					.describe('Delta: estados a agregar o reemplazar por id sin reenviar el resto del flujo'),
				removeStateIds: z
					.array(z.string().min(1))
					.min(1)
					.optional()
					.describe('Delta: ids de estados a eliminar del flujo'),
				states: z
					.array(flowStateInputSchema)
					.min(1)
					.optional()
					.describe('Reemplazo completo de todos los estados (usar solo si cambiás casi todo el flujo)')
			}),
			execute: async (ctx, args) => {
				const input = parseOrThrow(
					z.object({
						flowId: z.string().min(1),
						name: z.string().min(1).optional(),
						description: z.string().optional(),
						initialStateId: z.string().min(1).optional(),
						upsertStates: z.array(flowStateInputSchema).min(1).optional(),
						removeStateIds: z.array(z.string().min(1)).min(1).optional(),
						states: z.array(flowStateInputSchema).min(1).optional()
					}),
					args
				);
				const { agentFlowService, draftService } = getServices();
				const existing = await agentFlowService.getFlowById(ctx.businessId, input.flowId);
				if (!existing) throw new Error('Flujo no encontrado.');

				// Si ya existe un borrador activo para este flujo, aplicamos el delta sobre ese borrador
				const activeDraft = await draftService.getOrCreateActiveDraft(ctx.businessId, ctx.sessionId);
				const draftEntryId = `agent_flow:${existing.id}`;
				const existingDraftEntry = activeDraft.draft.payload.entries.find(
					(e) => e.entryId === draftEntryId && e.entityType === 'agent_flow'
				);
				const baseData = existingDraftEntry?.data;
				const baseStates = Array.isArray(baseData?.states)
					? normalizeStates(baseData.states)
					: existing.states;

				let mergedStates = baseStates;
				if (input.states) {
					mergedStates = normalizeStates(input.states);
				} else if (input.upsertStates || input.removeStateIds) {
					const removeSet = new Set(input.removeStateIds ?? []);
					const remaining = baseStates.filter((s) => !removeSet.has(s.id));
					const incoming = input.upsertStates ? normalizeStates(input.upsertStates) : [];
					const byId = new Map(remaining.map((s) => [s.id, s]));
					for (const st of incoming) {
						byId.set(st.id, st);
					}
					mergedStates = Array.from(byId.values());
				}

				const initialStateId =
					input.initialStateId ?? baseData?.initialStateId ?? existing.initialStateId;
				const states = autoLayoutStates(mergedStates, initialStateId);
				const { ctx: vctx } = await buildFlowValidationContext(ctx.businessId, existing.id);
				const { errors, warnings } = validateFlowGraph(states, initialStateId, vctx);
				throwIfInvalid(errors);

				const finalName = input.name ?? baseData?.name ?? existing.name;
				const finalDescription =
					input.description ?? baseData?.description ?? existing.description ?? null;

				const { entry, summary } = await draftService.upsertEntry({
					businessId: ctx.businessId,
					sessionId: ctx.sessionId,
					entryId: draftEntryId,
					entityType: 'agent_flow',
					action: 'update',
					targetId: existing.id,
					data: {
						name: finalName,
						description: finalDescription,
						initialStateId,
						states
					},
					merge: false
				});
				const transitionsCount = states.reduce((acc, s) => acc + s.transitions.length, 0);
				return {
					savedInDraft: true,
					entryId: entry.entryId,
					flowPreview: {
						id: existing.id,
						name: finalName,
						initialStateId,
						statesCount: states.length,
						transitionsCount
					},
					readyToCommit: summary.readyToCommit,
					warnings,
					nextStep:
						'Los cambios del flujo quedaron en el borrador activo. Pedile confirmación al usuario para ejecutar commit_draft y luego publish_flow si quiere activarlo.'
				};
			}
		},
		{
			name: 'publish_flow',
			description:
				'Publica el borrador de un flujo para que lo use el bot con clientes reales. Revalida el grafo antes. Opcionalmente lo activa y/o lo marca como flujo por defecto. Confirma con el usuario antes de usarla.',
			schema: z.object({
				flowId: z.string().min(1),
				activate: z.boolean().default(true).describe('Si es true, deja el flujo activo'),
				makeDefault: z
					.boolean()
					.default(false)
					.describe('Si es true, lo marca como flujo por defecto (el que inicia las conversaciones nuevas)')
			}),
			execute: async (ctx, args) => {
				const input = parseOrThrow(
					z.object({
						flowId: z.string().min(1),
						activate: z.boolean().default(true),
						makeDefault: z.boolean().default(false)
					}),
					args
				);
				const { agentFlowService } = getServices();
				const existing = await agentFlowService.getFlowById(ctx.businessId, input.flowId);
				if (!existing) throw new Error('Flujo no encontrado.');
				const { ctx: vctx } = await buildFlowValidationContext(ctx.businessId, existing.id);
				const { errors, warnings } = validateFlowGraph(
					existing.states,
					existing.initialStateId,
					vctx
				);
				throwIfInvalid(errors);
				const published = await agentFlowService.publishFlow(ctx.businessId, existing.id, {
					isActive: input.activate,
					...(input.makeDefault ? { isDefault: true } : {})
				});
				if (!published) throw new Error('No se pudo publicar el flujo.');
				return { published: true, flow: summarizeFlow(published), warnings };
			}
		},
		{
			name: 'get_historical_forecast_prefill',
			description:
				'Calcula el promedio histórico de ventas por producto para el mismo día de la semana que targetDate, útil para pre-llenar el forecast efímero del MRP.',
			schema: z.object({
				targetDate: z
					.string()
					.optional()
					.describe('Fecha objetivo YYYY-MM-DD (por defecto hoy).'),
				lookbackWeeks: z
					.number()
					.int()
					.min(1)
					.max(52)
					.default(8)
					.describe('Cantidad de semanas hacia atrás a promediar (por defecto 8).')
			}),
			execute: async (ctx, args) => {
				const parsed = parseOrThrow(
					z.object({
						targetDate: z.string().optional(),
						lookbackWeeks: z.number().int().min(1).max(52).default(8)
					}),
					args
				);
				const targetDate = parseTargetDate(parsed.targetDate, false);
				const { productionOrderService, orderService } = getServices();
				const [averages, products] = await Promise.all([
					productionOrderService.getHistoricalForecastPrefill(
						ctx.businessId,
						targetDate,
						parsed.lookbackWeeks
					),
					orderService.listSalesProducts(ctx.businessId)
				]);
				const productsById = new Map(products.map((p) => [p.id, p]));
				return {
					targetDate: targetDate.toISOString().slice(0, 10),
					lookbackWeeks: parsed.lookbackWeeks,
					suggestions: Object.entries(averages).map(([salesProductId, averageQuantity]) => {
						const prod = productsById.get(salesProductId);
						return {
							salesProductId,
							code: prod?.code ?? null,
							name: prod?.name ?? salesProductId,
							averageQuantity
						};
					})
				};
			}
		},
		{
			name: 'calculate_mrp_plan',
			description:
				'Simula el plan MRP (solo lectura, no modifica la base de datos) combinando forecast efímero, encargos confirmados, stock útil (menos reservas abiertas) y órdenes de producción en curso. Devuelve qué producir, qué comprar y sub-recetas al vuelo propagadas.',
			schema: mrpPlanInputSchema,
			execute: async (ctx, args) => {
				const parsed = parseOrThrow(mrpPlanInputSchema, args);
				const params = await resolveMrpParams(ctx.businessId, parsed);
				const { productionOrderService } = getServices();
				const plan = await productionOrderService.calculateMrpPlan(ctx.businessId, params);
				return {
					targetDate: params.targetDate.toISOString().slice(0, 10),
					productionRows: plan.productionRows,
					shoppingList: plan.shoppingList,
					phantomRows: plan.phantomRows,
					totalEstimatedPurchaseCost: plan.totalEstimatedPurchaseCost
				};
			}
		},
		{
			name: 'confirm_mrp_plan',
			description:
				'Confirma un plan MRP: crea en una transacción todas las órdenes de producción faltantes compartiendo planningBatchId y devuelve la lista de compras estimada. Confirma siempre con el usuario antes de ejecutarla.',
			schema: mrpPlanInputSchema.extend({
				notes: z.string().optional().describe('Notas opcionales para las órdenes creadas.')
			}),
			execute: async (ctx, args) => {
				const parsed = parseOrThrow(
					mrpPlanInputSchema.extend({ notes: z.string().optional() }),
					args
				);
				const params = await resolveMrpParams(ctx.businessId, parsed);
				const { productionOrderService } = getServices();
				const res = await productionOrderService.confirmMrpPlan(ctx.businessId, {
					...params,
					notes: parsed.notes?.trim() || null
				});
				return {
					confirmed: true,
					planningBatchId: res.planningBatchId,
					createdOrdersCount: res.createdOrders.length,
					createdOrders: res.createdOrders.map((po) => ({
						id: po.id,
						itemId: po.itemId,
						plannedQuantity: po.plannedQuantity,
						status: po.status,
						source: po.source,
						scheduledFor: po.scheduledFor
					})),
					shoppingList: res.shoppingList,
					totalEstimatedPurchaseCost: res.totalEstimatedPurchaseCost
				};
			}
		},
		{
			name: 'list_production_orders',
			description:
				'Lista la cola de órdenes de producción ordenada Bottom-Up (bases/sub-ensambles primero, productos finales al último) con su semáforo informativo de disponibilidad de componentes.',
			schema: z.object({
				status: z
					.enum(['open', 'planned', 'in_progress', 'completed', 'cancelled', 'all'])
					.default('open')
					.describe('"open" (default) muestra planned e in_progress.'),
				planningBatchId: z
					.string()
					.optional()
					.describe('Filtrar por el planningBatchId devuelto al confirmar un plan MRP.'),
				limit: z.number().int().min(1).max(100).default(30)
			}),
			execute: async (ctx, args) => {
				const parsed = parseOrThrow(
					z.object({
						status: z
							.enum(['open', 'planned', 'in_progress', 'completed', 'cancelled', 'all'])
							.default('open'),
						planningBatchId: z.string().optional(),
						limit: z.number().int().min(1).max(100).default(30)
					}),
					args
				);
				const { productionOrderService } = getServices();
				const all = await productionOrderService.listProductionOrdersWithReadiness(ctx.businessId);
				const filtered = all.filter((po) => {
					if (parsed.planningBatchId && po.planningBatchId !== parsed.planningBatchId) return false;
					if (parsed.status === 'all') return true;
					if (parsed.status === 'open') {
						return po.status === 'planned' || po.status === 'in_progress';
					}
					return po.status === (parsed.status as ProductionOrderStatus);
				});
				return {
					total: filtered.length,
					orders: filtered.slice(0, parsed.limit).map((po) => ({
						id: po.id,
						itemId: po.itemId,
						itemCode: po.item?.code ?? null,
						itemName: po.item?.name ?? null,
						baseUnit: po.item?.baseUnit ?? null,
						plannedQuantity: po.plannedQuantity,
						producedQuantity: po.producedQuantity,
						status: po.status,
						source: po.source,
						bomDepth: po.bomDepth,
						readiness: po.readiness,
						scheduledFor: po.scheduledFor,
						planningBatchId: po.planningBatchId,
						parentProductionOrderId: po.parentProductionOrderId,
						notes: po.notes
					}))
				};
			}
		},
		{
			name: 'create_production_order',
			description:
				'Previsualiza (previewOnly: true) o crea una orden de producción manual. Calcula automáticamente sub-ensambles y compras faltantes; por defecto genera también las sub-órdenes faltantes enlazadas al padre. Confirma con el usuario antes de crear.',
			schema: z.object({
				itemRef: z.string().min(1).describe('ID, código o nombre exacto del artículo a producir'),
				quantity: z.number().positive().describe('Cantidad a producir en la unidad base del artículo'),
				scheduledFor: z
					.string()
					.optional()
					.describe('Fecha programada YYYY-MM-DD (por defecto hoy).'),
				generateSubOrders: z
					.boolean()
					.default(true)
					.describe('Si true (default), crea también las sub-órdenes faltantes detectadas.'),
				previewOnly: z
					.boolean()
					.default(false)
					.describe('Si true, solo calcula el desglose de faltantes sin crear nada en la base de datos.'),
				notes: z.string().optional()
			}),
			execute: async (ctx, args) => {
				const parsed = parseOrThrow(
					z.object({
						itemRef: z.string().min(1),
						quantity: z.number().positive(),
						scheduledFor: z.string().optional(),
						generateSubOrders: z.boolean().default(true),
						previewOnly: z.boolean().default(false),
						notes: z.string().optional()
					}),
					args
				);
				const { itemService, productionOrderService } = getServices();
				const items = await itemService.listItems(ctx.businessId);
				const targetItem = resolveItemByRef(items, parsed.itemRef);
				const scheduledFor = parseTargetDate(parsed.scheduledFor, true);

				if (parsed.previewOnly) {
					const preview = await productionOrderService.previewManualProductionOrder(
						ctx.businessId,
						{
							itemId: targetItem.id,
							quantity: parsed.quantity,
							scheduledFor
						}
					);
					return {
						previewOnly: true,
						item: {
							id: targetItem.id,
							code: targetItem.code,
							name: targetItem.name,
							baseUnit: targetItem.baseUnit
						},
						requestedQuantity: parsed.quantity,
						subOrders: preview.subOrders,
						shoppingList: preview.shoppingList,
						totalEstimatedPurchaseCost: preview.totalEstimatedPurchaseCost
					};
				}

				const created = await productionOrderService.createManualProductionOrder(ctx.businessId, {
					itemId: targetItem.id,
					quantity: parsed.quantity,
					scheduledFor,
					generateSubOrders: parsed.generateSubOrders,
					notes: parsed.notes?.trim() || null
				});
				return {
					created: true,
					parentOrder: {
						id: created.parentOrder.id,
						itemId: created.parentOrder.itemId,
						plannedQuantity: created.parentOrder.plannedQuantity,
						status: created.parentOrder.status
					},
					subOrders: created.subOrders.map((po) => ({
						id: po.id,
						itemId: po.itemId,
						plannedQuantity: po.plannedQuantity,
						parentProductionOrderId: po.parentProductionOrderId
					}))
				};
			}
		},
		{
			name: 'manage_production_order',
			description:
				'Inicia ("start"), completa atómicamente ("complete") o cancela ("cancel") una orden de producción. Al completar, si no se pasan actualConsumptions, usa el consumo teórico prorrateado. Confirma siempre con el usuario antes de completar o cancelar.',
			schema: z.object({
				action: z.enum(['start', 'complete', 'cancel']),
				productionOrderId: z.string().min(1).describe('ID de la orden de producción'),
				producedQuantity: z
					.number()
					.positive()
					.optional()
					.describe('Solo para "complete": cantidad real producida (por defecto el remanente planificado).'),
				actualConsumptions: z
					.array(
						z.object({
							itemRef: z.string().min(1).describe('ID, código o nombre exacto del componente consumido'),
							quantity: z.number().min(0).describe('Cantidad real consumida en unidad base del componente')
						})
					)
					.optional()
					.describe('Solo para "complete": consumos reales ajustados; si se omite usa los teóricos.'),
				scraps: z
					.array(
						z.object({
							itemRef: z.string().min(1).describe('ID, código o nombre exacto del artículo descartado'),
							quantity: z.number().positive(),
							reason: z.enum(STOCK_LOSS_REASONS),
							notes: z.string().optional()
						})
					)
					.optional()
					.describe('Solo para "complete": descartes/mermas opcionales a registrar.'),
				notes: z.string().optional()
			}),
			execute: async (ctx, args) => {
				const parsed = parseOrThrow(
					z.object({
						action: z.enum(['start', 'complete', 'cancel']),
						productionOrderId: z.string().min(1),
						producedQuantity: z.number().positive().optional(),
						actualConsumptions: z
							.array(z.object({ itemRef: z.string().min(1), quantity: z.number().min(0) }))
							.optional(),
						scraps: z
							.array(
								z.object({
									itemRef: z.string().min(1),
									quantity: z.number().positive(),
									reason: z.enum(STOCK_LOSS_REASONS),
									notes: z.string().optional()
								})
							)
							.optional(),
						notes: z.string().optional()
					}),
					args
				);
				const { productionOrderService, productionOrderRepository, itemService } = getServices();

				if (parsed.action === 'start') {
					const updated = await productionOrderService.startProductionOrder(
						ctx.businessId,
						parsed.productionOrderId
					);
					return { started: true, productionOrder: updated };
				}

				if (parsed.action === 'cancel') {
					const updated = await productionOrderService.cancelProductionOrder(
						ctx.businessId,
						parsed.productionOrderId
					);
					return { cancelled: true, productionOrder: updated };
				}

				const order = await productionOrderRepository.findById(
					parsed.productionOrderId,
					ctx.businessId
				);
				if (!order) {
					throw new Error(`No se encontró la orden de producción "${parsed.productionOrderId}".`);
				}
				const producedQuantity =
					parsed.producedQuantity ??
					Math.max(0.0001, order.plannedQuantity - order.producedQuantity);

				const items =
					(parsed.actualConsumptions && parsed.actualConsumptions.length > 0) ||
					(parsed.scraps && parsed.scraps.length > 0)
						? await itemService.listItems(ctx.businessId)
						: [];

				const actualConsumptions =
					parsed.actualConsumptions && parsed.actualConsumptions.length > 0
						? parsed.actualConsumptions.map((c) => ({
								itemId: resolveItemByRef(items, c.itemRef).id,
								quantity: c.quantity
							}))
						: (
								await productionOrderService.getTheoreticalConsumption(
									ctx.businessId,
									parsed.productionOrderId,
									producedQuantity
								)
							).map((line) => ({
								itemId: line.itemId,
								quantity: line.theoreticalQuantity
							}));

				const scraps = (parsed.scraps ?? []).map((s) => ({
					itemId: resolveItemByRef(items, s.itemRef).id,
					quantity: s.quantity,
					reason: s.reason as StockLossReason,
					notes: s.notes
				}));

				const completed = await productionOrderService.completeProductionOrder(ctx.businessId, {
					productionOrderId: parsed.productionOrderId,
					producedQuantity,
					actualConsumptions,
					scraps,
					recordedByUserId: ctx.userId ?? null,
					notes: parsed.notes?.trim() || null
				});
				return {
					completed: true,
					productionOrder: {
						id: completed.productionOrder.id,
						status: completed.productionOrder.status,
						producedQuantity: completed.productionOrder.producedQuantity,
						generatedBatchId: completed.productionOrder.generatedBatchId,
						consumedSnapshot: completed.productionOrder.consumedSnapshot
					},
					targetItem: {
						id: completed.targetItem.id,
						code: completed.targetItem.code,
						name: completed.targetItem.name,
						currentStock: completed.targetItem.currentStock,
						baseUnit: completed.targetItem.baseUnit
					},
					generatedBatch: completed.generatedBatch
				};
			}
		}
	];

	private static readonly INTERNAL_REDUNDANT_TOOLS = new Set([
		'get_tenant_info',
		'get_entity_schemas',
		'get_draft_status'
	]);

	getToolDefinitions(): McpToolDefinition<any>[] {
		return this.tools;
	}

	getAiTools(options?: { excludeInternalRedundant?: boolean }): AiTool[] {
		const list = options?.excludeInternalRedundant
			? this.tools.filter((t) => !McpRegistryService.INTERNAL_REDUNDANT_TOOLS.has(t.name))
			: this.tools;
		return list.map((t) => toAiTool(t));
	}

	getMcpProtocolToolsList() {
		return this.tools.map((t) => ({
			name: t.name,
			description: t.description,
			inputSchema: zodToMcpInputSchema(t.schema)
		}));
	}

	async executeTool(
		name: string,
		context: McpExecutionContext,
		args: Record<string, any>
	): Promise<any> {
		const tool = this.tools.find((t) => t.name === name);
		if (!tool) {
			throw new Error(`Herramienta MCP desconocida: "${name}"`);
		}
		return tool.execute(context, args ?? {});
	}
}

let mcpRegistrySingleton: McpRegistryService | null = null;

export function getMcpRegistry(): McpRegistryService {
	if (!mcpRegistrySingleton) {
		mcpRegistrySingleton = new McpRegistryService();
	}
	return mcpRegistrySingleton;
}
