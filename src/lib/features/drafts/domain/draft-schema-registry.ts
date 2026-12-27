import { z } from 'zod';
import {
	LOT_SIZING_MODES,
	RECIPE_BATCH_MODES,
	REPLENISHMENT_MODES,
	SHELF_LIFE_POLICIES,
	UNITS_OF_MEASURE
} from '#lib/features/items/domain/item.entity';
import { PAYMENT_STATUSES } from '#lib/features/orders/domain/order.entity';
import { CHAT_EVENT_COLORS } from '#lib/features/messaging/domain/chat-event.entity';
import type { DraftAction, DraftEntityType, DraftFieldIssue } from './draft.entity';

/**
 * Schemas de Zod enriquecidos con .describe() para guiar automáticamente a los agentes (MCP / Chat)
 * sobre qué datos son obligatorios, qué valores aceptan y qué preguntas hacer al usuario cuando faltan.
 */

export const draftInlineIngredientSchema = z
	.object({
		componentRef: z
			.string()
			.min(1, 'Debes indicar el artículo o sub-receta componente')
			.describe(
				'ID, código (ej: ART-001), nombre o entryId en el borrador (ej: "harina") del ingrediente que lleva la receta'
			),
		quantity: z
			.number({ error: 'Falta definir la cantidad del ingrediente en la receta' })
			.positive('La cantidad del ingrediente debe ser mayor a 0')
			.describe('Cantidad necesaria de este ingrediente para producir una tanda (yieldQuantity) de la receta'),
		unit: z
			.enum(UNITS_OF_MEASURE, {
				error: 'Falta definir la unidad del ingrediente (g, kg, ml, l, unit)'
			})
			.describe('Unidad de medida del ingrediente en la receta: "g", "kg", "ml", "l" o "unit"')
	})
	.describe('Ingrediente que forma parte de una elaboración/receta');

export const draftItemCreateSchema = z
	.object({
		name: z
			.string({ error: 'Falta el nombre del artículo' })
			.min(1, 'El nombre del artículo es obligatorio')
			.describe('Nombre del artículo de inventario (ej: "Harina 0000", "Bizcochuelo de Vainilla")'),
		replenishmentMode: z
			.enum(REPLENISHMENT_MODES, {
				error: 'Falta definir cómo se obtiene: "buy" (compra), "make" (producción) o "both" (ambos)'
			})
			.describe(
				'Cómo se obtiene el artículo: "buy" para artículos comprados, "make" para artículos producidos con receta, o "both" para ambos'
			),
		baseUnit: z
			.enum(UNITS_OF_MEASURE, {
				error: 'Falta la unidad de medida base ("g", "kg", "ml", "l" o "unit")'
			})
			.describe(
				'Unidad de medida en la que se controla el stock de este ítem: "g" (gramos), "kg" (kilos), "ml" (mililitros), "l" (litros) o "unit" (unidades)'
			),
		referenceCost: z
			.number({ error: 'Falta el costo de compra de referencia' })
			.min(0, 'El costo de referencia no puede ser negativo')
			.optional()
			.describe(
				'Costo de compra de referencia (obligatorio para modo "buy" o "both"). Preguntar al usuario si no lo especificó'
			),
		purchaseQuantity: z
			.number()
			.positive('La cantidad de compra debe ser mayor a 0')
			.default(1)
			.describe(
				'Cantidad en baseUnit a la que corresponde el referenceCost (ej: 1 si baseUnit es "kg" y el costo es por 1 kg; o 1000 si baseUnit es "g" y el costo es por 1000 g)'
			),
		yieldQuantity: z
			.number()
			.positive('El rendimiento de la receta debe ser mayor a 0')
			.default(1)
			.describe(
				'Rendimiento base cuando tiene receta ("make" o "both"): cuántas unidades (en baseUnit) rinde la receta'
			),
		currentStock: z
			.number()
			.min(0, 'El stock inicial no puede ser negativo')
			.default(0)
			.describe('Stock disponible inicial expresado en baseUnit (por defecto 0 si no se indica)'),
		minStock: z
			.number()
			.min(0, 'El stock mínimo no puede ser negativo')
			.default(0)
			.describe('Stock mínimo de alerta en baseUnit'),
		prepTimeMinutes: z
			.number()
			.min(0)
			.default(0)
			.describe('Minutos de preparación activa (para elaboraciones)'),
		passiveTimeMinutes: z
			.number()
			.min(0)
			.default(0)
			.describe('Minutos de cocción/horneado o reposo pasivo (para elaboraciones)'),
		lotSizingMode: z
			.enum(LOT_SIZING_MODES)
			.optional()
			.describe(
				'Regla de loteo al planificar producción: "batch_multiple" (múltiplo de tanda), "exact" (cantidad exacta) o "min_plus_step" (mínimo inicial + paso)'
			),
		batchStep: z
			.number()
			.positive('El paso de lote debe ser mayor a 0')
			.nullable()
			.optional()
			.describe('Paso de lote opcional (si se omite usa yieldQuantity)'),
		minBatchQuantity: z
			.number()
			.positive('La cantidad mínima de lote debe ser mayor a 0')
			.nullable()
			.optional()
			.describe('Cantidad mínima inicial opcional (solo para "min_plus_step")'),
		isPhantom: z
			.boolean()
			.optional()
			.describe(
				'Si true, sub-receta al vuelo: no guarda stock ni crea orden de producción propia; sus ingredientes pasan directo a la orden del padre'
			),
		batchMode: z
			.enum(RECIPE_BATCH_MODES)
			.optional()
			.describe('Compatibilidad legacy: "fixed_batch" o "divisible" (preferir lotSizingMode)'),
		shelfLifePolicy: z
			.enum(SHELF_LIFE_POLICIES)
			.optional()
			.describe(
				'Opcional (para elaboraciones): política de vida útil: "none" (sin vencimiento), "immediate" (uso inmediato, sin stock físico), "hours" (horas), "end_of_day" (fin del día) o "days" (días)'
			),
		shelfLifeValue: z
			.number()
			.positive('La duración de vida útil debe ser mayor a 0')
			.nullable()
			.optional()
			.describe(
				'Opcional (para elaboraciones): duración numérica de vida útil cuando shelfLifePolicy es "hours" (en horas) o "days" (en días)'
			),
		notes: z.string().optional().nullable().describe('Notas o instrucciones adicionales'),
		ingredients: z
			.array(draftInlineIngredientSchema)
			.optional()
			.describe(
				'Lista de ingredientes de la receta cuando replenishmentMode es "make" o "both". También pueden agregarse por separado como entradas "recipe_line"'
			)
	})
	.superRefine((val, ctx) => {
		if (
			val.replenishmentMode === 'buy' &&
			(val.referenceCost === undefined || val.referenceCost === null)
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['referenceCost'],
				message:
					'Para un artículo de compra ("buy") es necesario definir el costo de compra de referencia (referenceCost). Pregúntale al usuario cuánto le cuesta.'
			});
		}
		if (
			(val.shelfLifePolicy === 'hours' || val.shelfLifePolicy === 'days') &&
			(!val.shelfLifeValue || val.shelfLifeValue <= 0)
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['shelfLifeValue'],
				message:
					val.shelfLifePolicy === 'hours'
						? 'Debes indicar la cantidad de horas de vida útil (mayor a 0).'
						: 'Debes indicar la cantidad de días de vida útil (mayor a 0).'
			});
		}
	})
	.describe('Esquema para crear un artículo ("buy", "make" o "both") en el inventario');

export const draftItemUpdateSchema = z
	.object({
		name: z.string().min(1).optional().describe('Nuevo nombre del artículo'),
		replenishmentMode: z
			.enum(REPLENISHMENT_MODES)
			.optional()
			.describe('Nuevo modo de obtención: "buy" (compra), "make" (producción) o "both" (ambos)'),
		baseUnit: z.enum(UNITS_OF_MEASURE).optional().describe('Nueva unidad de medida base'),
		referenceCost: z.number().min(0).optional().describe('Nuevo costo de compra de referencia'),
		purchaseQuantity: z.number().positive().optional().describe('Nueva cantidad de referencia de compra'),
		yieldQuantity: z.number().positive().optional().describe('Nuevo rendimiento de la receta'),
		currentStock: z.number().min(0).optional().describe('Nuevo stock actual'),
		minStock: z.number().min(0).optional().describe('Nuevo stock mínimo de alerta'),
		prepTimeMinutes: z.number().min(0).optional().describe('Minutos de trabajo activo'),
		passiveTimeMinutes: z.number().min(0).optional().describe('Minutos de tiempo pasivo/horno'),
		lotSizingMode: z
			.enum(LOT_SIZING_MODES)
			.optional()
			.describe('Nueva regla de loteo: "batch_multiple", "exact" o "min_plus_step"'),
		batchStep: z
			.number()
			.positive('El paso de lote debe ser mayor a 0')
			.nullable()
			.optional()
			.describe('Nuevo paso de lote opcional'),
		minBatchQuantity: z
			.number()
			.positive('La cantidad mínima de lote debe ser mayor a 0')
			.nullable()
			.optional()
			.describe('Nueva cantidad mínima inicial (solo para "min_plus_step")'),
		isPhantom: z
			.boolean()
			.optional()
			.describe('Si true, sub-receta al vuelo sin stock ni orden de producción propia'),
		batchMode: z
			.enum(RECIPE_BATCH_MODES)
			.optional()
			.describe('Compatibilidad legacy: "fixed_batch" o "divisible" (preferir lotSizingMode)'),
		shelfLifePolicy: z
			.enum(SHELF_LIFE_POLICIES)
			.optional()
			.describe(
				'Política de vida útil: "none" (sin vencimiento), "immediate" (uso inmediato sin stock), "hours" (horas), "end_of_day" (fin del día) o "days" (días)'
			),
		shelfLifeValue: z
			.number()
			.positive('La duración de vida útil debe ser mayor a 0')
			.nullable()
			.optional()
			.describe('Duración numérica de vida útil cuando shelfLifePolicy es "hours" o "days"'),
		notes: z.string().optional().nullable().describe('Notas actualizadas'),
		ingredients: z
			.array(draftInlineIngredientSchema)
			.optional()
			.describe('Ingredientes a agregar a la receta de esta elaboración')
	})
	.refine((val) => Object.keys(val).length > 0, 'Debes indicar al menos un campo para actualizar')
	.describe('Esquema para actualizar campos o ingredientes de un ítem existente');

export const draftRecipeLineCreateSchema = z
	.object({
		parentRef: z
			.string({ error: 'Falta indicar el artículo padre de la receta' })
			.min(1, 'El artículo padre es obligatorio')
			.describe(
				'ID, código, nombre o entryId en el borrador del artículo con receta ("make" o "both") al que pertenece esta línea'
			),
		componentRef: z
			.string({ error: 'Falta indicar el ingrediente/componente' })
			.min(1, 'El ingrediente componente es obligatorio')
			.describe(
				'ID, código, nombre o entryId en el borrador del artículo o sub-receta que se usa como componente'
			),
		quantity: z
			.number({ error: 'Falta indicar la cantidad del ingrediente' })
			.positive('La cantidad debe ser mayor a 0')
			.describe('Cantidad del ingrediente que lleva la receta'),
		unit: z
			.enum(UNITS_OF_MEASURE, {
				error: 'Falta la unidad de medida del ingrediente ("g", "kg", "ml", "l", "unit")'
			})
			.describe('Unidad de medida de la cantidad en la receta (debe ser compatible con la unidad del artículo)'),
		notes: z.string().optional().nullable().describe('Notas de preparación para este ingrediente')
	})
	.describe('Esquema para agregar un ingrediente a una Elaboración / Receta');

export const draftRecipeLineUpdateSchema = z
	.object({
		quantity: z.number().positive().optional().describe('Nueva cantidad del ingrediente en la receta'),
		unit: z.enum(UNITS_OF_MEASURE).optional().describe('Nueva unidad de medida compatible'),
		notes: z.string().optional().nullable().describe('Nuevas notas del ingrediente')
	})
	.describe('Esquema para modificar una línea de receta existente');

export const draftSalesProductComponentSchema = z
	.object({
		itemRef: z
			.string({ error: 'Falta el ítem de inventario vinculado al producto de venta' })
			.min(1, 'Debes indicar el ítem de inventario')
			.describe(
				'ID, código, nombre o entryId en el borrador del ítem de inventario o elaboración que se entrega al vender este producto'
			),
		quantity: z
			.number({ error: 'Falta la cantidad del componente' })
			.positive('La cantidad debe ser mayor a 0')
			.default(1)
			.describe('Cantidad del ítem de inventario que consume 1 unidad de este producto comercial')
	})
	.describe('Vínculo entre el producto comercial del catálogo y el ítem de inventario/receta');

export const draftProductOptionChoiceSchema = z
	.object({
		id: z.string().optional().describe('ID opcional de la opción'),
		label: z
			.string()
			.min(1, 'El nombre de la opción es obligatorio')
			.describe('Nombre visible de la opción (ej: "10 porciones", "Extra dulce de leche")'),
		price: z
			.number()
			.min(0)
			.default(0)
			.describe('Precio final si el grupo usa priceMode "override", o recargo si usa "add"'),
		directCost: z
			.number()
			.min(0)
			.nullable()
			.optional()
			.describe('Costo directo opcional de esta opción cuando no tiene insumos vinculados'),
		isDefault: z.boolean().optional().describe('Si viene preseleccionada por defecto'),
		isActive: z.boolean().optional().default(true).describe('Si la opción está activa'),
		stockComponents: z
			.array(draftSalesProductComponentSchema)
			.optional()
			.describe('Opcional: insumos/elaboraciones que consume esta opción')
	})
	.describe('Opción individual dentro de un grupo');

export const draftProductOptionGroupSchema = z
	.object({
		id: z.string().optional().describe('ID opcional del grupo'),
		name: z
			.string()
			.min(1, 'El nombre del grupo es obligatorio')
			.describe('Nombre del grupo (ej: "Porciones", "Relleno", "Dedicatoria")'),
		type: z
			.enum(['single_select', 'multi_select', 'text_input'])
			.describe('"single_select" (única/variante), "multi_select" (extras) o "text_input" (campo de texto)'),
		required: z.boolean().default(false).describe('Si es requerido elegir/completar este grupo'),
		enabled: z.boolean().optional().default(true).describe('Si el grupo está habilitado'),
		priceMode: z
			.enum(['add', 'override'])
			.optional()
			.describe('Solo single_select: "override" reemplaza el precio base (variante), "add" suma recargo'),
		stockMode: z
			.enum(['add', 'replace'])
			.optional()
			.describe('Solo single_select: "replace" reemplaza la receta/stock base, "add" suma insumos'),
		minSelections: z.number().int().min(0).optional().describe('Mínimo de selecciones (multi_select)'),
		maxSelections: z.number().int().min(1).optional().describe('Máximo de selecciones (multi_select)'),
		inputType: z.enum(['text', 'textarea', 'number']).optional().describe('Tipo de campo (text_input)'),
		placeholder: z.string().optional().describe('Texto de ayuda (text_input)'),
		maxLength: z.number().int().min(1).optional().describe('Largo máximo (text_input)'),
		options: z
			.array(draftProductOptionChoiceSchema)
			.optional()
			.describe('Opciones disponibles (obligatorio para single_select y multi_select)')
	})
	.describe('Grupo de variantes, extras o campo de texto de un producto de venta');

export const draftSalesProductCreateSchema = z
	.object({
		name: z
			.string({ error: 'Falta el nombre comercial del producto' })
			.min(1, 'El nombre comercial es obligatorio')
			.describe('Nombre comercial del producto en el catálogo de ventas'),
		salePrice: z
			.number({ error: 'Falta el precio de venta al público (salePrice)' })
			.min(0, 'El precio de venta no puede ser negativo')
			.describe('Precio de venta al público por unidad. Preguntar al usuario si no lo especificó'),
		description: z
			.string()
			.optional()
			.nullable()
			.describe('Descripción comercial para el catálogo y bot de atención'),
		isShortcut: z
			.boolean()
			.default(false)
			.describe('Si aparece como botón rápido en el mostrador de pedidos'),
		directCost: z
			.number()
			.min(0)
			.nullable()
			.optional()
			.describe('Costo directo opcional del producto cuando no tiene receta/insumos vinculados'),
		directStock: z
			.number()
			.min(0)
			.nullable()
			.optional()
			.describe('Stock directo opcional cuando el producto no tiene componentes de inventario'),
		optionGroups: z
			.array(draftProductOptionGroupSchema)
			.optional()
			.describe('Grupos de variantes (single_select), extras (multi_select) o campos de texto (text_input) del producto'),
		components: z
			.array(draftSalesProductComponentSchema)
			.optional()
			.default([])
			.describe(
				'Opcional: lista de ítems o elaboraciones del inventario vinculados a este producto de venta para descontar stock y calcular costos (BOM). Puede quedar vacío si el producto se vende sin control de stock'
			)
	})
	.describe('Esquema para crear un Producto de Venta en el catálogo comercial');

export const draftSalesProductUpdateSchema = z
	.object({
		name: z.string().min(1).optional().describe('Nuevo nombre comercial'),
		salePrice: z.number().min(0).optional().describe('Nuevo precio de venta al público'),
		description: z.string().optional().nullable().describe('Nueva descripción comercial'),
		isActive: z.boolean().optional().describe('Si el producto está activo en el catálogo'),
		isShortcut: z.boolean().optional().describe('Si aparece en accesos rápidos'),
		directCost: z.number().min(0).nullable().optional().describe('Costo directo opcional'),
		directStock: z.number().min(0).nullable().optional().describe('Stock directo opcional'),
		optionGroups: z
			.array(draftProductOptionGroupSchema)
			.optional()
			.describe('Grupos de variantes, extras o campos de texto del producto'),
		components: z
			.array(draftSalesProductComponentSchema)
			.min(1)
			.optional()
			.describe('Nueva composición de ítems del producto comercial')
	})
	.describe('Esquema para actualizar un Producto de Venta existente');

const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/;

function isValidDeliveryDateTime(val: string): boolean {
	return ISO_DATETIME_REGEX.test(val) && !isNaN(new Date(val.replace(' ', 'T')).getTime());
}

export const draftOrderLineSchema = z
	.object({
		productRef: z
			.string({ error: 'Falta indicar qué producto del catálogo desea el cliente' })
			.min(1, 'El producto es obligatorio')
			.describe('ID, código (ej: PRD-001), nombre o entryId del producto comercial en el catálogo'),
		quantity: z
			.number({ error: 'Falta la cantidad solicitada del producto' })
			.positive('La cantidad debe ser mayor a 0')
			.describe('Cantidad de unidades que pide el cliente'),
		unitPrice: z
			.number()
			.min(0)
			.optional()
			.describe('Precio unitario (opcional: si se omite, se toma automáticamente del catálogo al confirmar)'),
		fulfillmentType: z
			.enum(['immediate', 'preorder'])
			.default('preorder')
			.describe(
				'Modalidad de entrega de esta línea: "immediate" (venta directa / entrega en el momento descontando stock) o "preorder" (encargo para otra fecha). Un pedido puede combinar líneas "immediate" y "preorder"'
			),
		notes: z.string().optional().nullable().describe('Aclaraciones sobre este producto (ej: decoración, sabor)'),
		selectedOptions: z
			.array(
				z.object({
					groupId: z.string().optional(),
					groupName: z.string().optional(),
					optionIds: z.array(z.string()).optional(),
					values: z.array(z.string()).optional(),
					textValue: z.string().optional()
				})
			)
			.optional()
			.nullable()
			.describe(
				'Opciones/variantes seleccionadas para este producto (requerido completar los grupos required del producto)'
			)
	})
	.describe('Producto solicitado dentro de un pedido');

export const draftOrderCreateSchema = z
	.object({
		customerRef: z
			.string()
			.trim()
			.optional()
			.nullable()
			.describe(
				'Opcional: ID, código (CLI-001), nombre, teléfono o entryId en el borrador del cliente registrado a asociar. Si el usuario elige no asociar cliente, omitir y usar solo customerName'
			),
		customerName: z
			.string()
			.trim()
			.optional()
			.nullable()
			.describe(
				'Nombre del cliente. OBLIGATORIO si al menos una línea es por encargo ("preorder") y no se asoció customerRef; OPCIONAL si todas las líneas son venta directa ("immediate"), en cuyo caso se registra como "Cliente Mostrador" si se omite'
			),
		customerPhone: z
			.string()
			.trim()
			.optional()
			.nullable()
			.describe('Teléfono de contacto del cliente (se completa automáticamente si se asocia customerRef)'),
		lines: z
			.array(draftOrderLineSchema, {
				error: 'Falta agregar los productos que desea llevar o encargar el cliente'
			})
			.min(1, 'El pedido o venta debe tener al menos un producto')
			.describe('Lista de productos y cantidades que componen la venta o pedido'),
		deliveryDate: z
			.string()
			.trim()
			.optional()
			.nullable()
			.describe(
				'Fecha y hora exacta de entrega o retiro en formato "YYYY-MM-DD HH:mm" (ej: "2026-12-02 12:30"). OBLIGATORIO si al menos una línea tiene fulfillmentType "preorder" (encargo o pedido combinado); OPCIONAL si todas las líneas son "immediate" (venta directa en el momento). Si el usuario da una fecha relativa o franja horaria, convertirla usando la fecha actual y los horarios del local'
			),
		paymentStatus: z
			.enum(PAYMENT_STATUSES)
			.default('pending')
			.describe('Estado de pago inicial: "pending", "partially_paid" o "paid" (en ventas directas suele ser "paid" si ya pagó)'),
		paidAmount: z
			.number()
			.min(0)
			.default(0)
			.describe('Monto dejado como seña o pago inicial'),
		status: z
			.enum(['unconfirmed', 'pending'])
			.default('pending')
			.describe('Estado inicial del pedido al confirmarse'),
		notes: z
			.string()
			.optional()
			.nullable()
			.describe('Notas generales del pedido, teléfono o detalles de entrega')
	})
	.superRefine((val, ctx) => {
		const hasPreorderLine = val.lines.some((line) => (line.fulfillmentType ?? 'preorder') === 'preorder');
		const rawCustomer = val.customerName?.trim() ?? '';
		const rawCustomerRef = val.customerRef?.trim() ?? '';
		const rawDate = val.deliveryDate?.trim() ?? '';

		if (hasPreorderLine && !rawCustomer && !rawCustomerRef) {
			ctx.addIssue({
				code: 'custom',
				path: ['customerName'],
				message: 'Falta el nombre o cliente asociado para el pedido por encargo.'
			});
		}

		if (hasPreorderLine && !rawDate) {
			ctx.addIssue({
				code: 'custom',
				path: ['deliveryDate'],
				message: 'Falta la fecha y hora de entrega para los productos por encargo (día y hora).'
			});
			return;
		}

		if (rawDate && !isValidDeliveryDateTime(rawDate)) {
			ctx.addIssue({
				code: 'custom',
				path: ['deliveryDate'],
				message: 'Debe incluir día y hora exacta en formato YYYY-MM-DD HH:mm (ej: "2026-12-02 12:30").'
			});
		}
	})
	.describe('Esquema para tomar un Pedido / Orden o Venta Directa en borrador (por chat o asistente)');

export const draftOrderUpdateSchema = z
	.object({
		customerRef: z.string().trim().optional().nullable().describe('Cliente registrado asociado'),
		customerName: z.string().min(1).optional().describe('Nombre actualizado del cliente'),
		customerPhone: z.string().trim().optional().nullable().describe('Teléfono actualizado del cliente'),
		lines: z.array(draftOrderLineSchema).min(1).optional().describe('Líneas actualizadas del pedido'),
		deliveryDate: z
			.string()
			.trim()
			.refine(
				(val) => !val || isValidDeliveryDateTime(val),
				'Debe incluir día y hora exacta en formato YYYY-MM-DD HH:mm'
			)
			.optional()
			.nullable()
			.describe('Nueva fecha y hora de entrega en formato "YYYY-MM-DD HH:mm"'),
		paymentStatus: z.enum(PAYMENT_STATUSES).optional().describe('Nuevo estado de pago'),
		paidAmount: z.number().min(0).optional().describe('Nuevo monto abonado'),
		notes: z.string().optional().nullable().describe('Notas actualizadas')
	})
	.describe('Esquema para modificar un pedido existente');

export const draftAgentFlowManualInputFieldSchema = z.object({
	key: z.string().min(1),
	label: z.string().min(1),
	placeholder: z.string().optional(),
	required: z.boolean().optional(),
	applyToDraftUnitPrice: z.boolean().optional()
});

export const draftStateLifecycleActionSchema = z.discriminatedUnion('type', [
	z.object({
		id: z.string().optional(),
		type: z.literal('notify'),
		topicId: z.string().min(1),
		messageTemplate: z.string().optional(),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('pause_bot'),
		mode: z.enum(['minutes', 'end_of_day']),
		durationMinutes: z.number().int().min(1).max(240).optional(),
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
		values: z.record(z.string(), z.string()),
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
		orderStatus: z.enum(['pending', 'unconfirmed']).optional(),
		paidAmountVar: z.string().optional(),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('reset_flow'),
		enabled: z.boolean().optional()
	}),
	z.object({
		id: z.string().optional(),
		type: z.literal('log_event'),
		eventKey: z.string().optional(),
		title: z.string(),
		description: z.string().optional(),
		color: z.enum(CHAT_EVENT_COLORS).optional(),
		enabled: z.boolean().optional()
	})
]);

export const draftAgentFlowTransitionSchema = z.object({
	id: z.string().optional(),
	when: z.string().default(''),
	targetType: z.enum(['state', 'flow']).default('state'),
	targetId: z.string().min(1, 'Cada transición necesita un targetId'),
	enabled: z.boolean().optional(),
	mode: z.enum(['ai', 'deterministic', 'manual']).optional(),
	matchType: z
		.enum(['exact', 'contains', 'regex', 'media_any', 'media_image', 'media_audio', 'media_video'])
		.optional(),
	patterns: z.array(z.string()).optional(),
	buttonLabel: z.string().optional(),
	replyMessage: z.string().optional(),
	autoRespond: z.boolean().optional(),
	inputFields: z.array(draftAgentFlowManualInputFieldSchema).optional(),
	actions: z.array(draftStateLifecycleActionSchema).optional(),
	groupId: z.string().optional(),
	position: z.object({ x: z.number(), y: z.number() }).optional()
});

export const draftAgentFlowStateSchema = z.object({
	id: z.string().min(1, 'Cada estado necesita un id'),
	name: z.string().min(1, 'Cada estado necesita un nombre'),
	mode: z.enum(['ai', 'static']).optional(),
	objective: z.string().default(''),
	staticMessage: z.string().optional(),
	fallbackMessage: z.string().optional(),
	enabled: z.boolean().default(true),
	isEnd: z.boolean().optional(),
	endResetMode: z.enum(['manual', 'timeout', 'next_day']).optional(),
	endResetMinutes: z.number().int().min(1).optional(),
	catalogMode: z.enum(['all', 'selected', 'none']).default('all'),
	allowedProductIds: z.array(z.string()).default([]),
	allowedTools: z.array(z.string()).default([]),
	allowImages: z.boolean().optional(),
	allowAudio: z.boolean().optional(),
	allowVideo: z.boolean().optional(),
	onEnter: z.array(draftStateLifecycleActionSchema).optional(),
	onExit: z.array(draftStateLifecycleActionSchema).optional(),
	onMessage: z.array(draftStateLifecycleActionSchema).optional(),
	transitions: z.array(draftAgentFlowTransitionSchema).default([]),
	position: z.object({ x: z.number(), y: z.number() }).optional()
});

export const draftAgentFlowCreateSchema = z
	.object({
		name: z.string({ error: 'Falta el nombre del flujo' }).min(1, 'El nombre del flujo es obligatorio'),
		description: z.string().nullable().optional(),
		initialStateId: z
			.string({ error: 'Falta definir el estado inicial (initialStateId)' })
			.min(1, 'El estado inicial es obligatorio'),
		states: z
			.array(draftAgentFlowStateSchema)
			.min(1, 'El flujo debe tener al menos un estado')
	})
	.describe('Esquema para crear un flujo del bot de ventas en el borrador');

export const draftAgentFlowUpdateSchema = z
	.object({
		name: z.string().min(1).optional(),
		description: z.string().nullable().optional(),
		initialStateId: z.string().min(1).optional(),
		states: z.array(draftAgentFlowStateSchema).min(1).optional()
	})
	.describe('Esquema para actualizar un flujo existente del bot en el borrador');

export const draftCustomerCreateSchema = z
	.object({
		name: z
			.string({ error: 'Falta el nombre del cliente' })
			.min(1, 'El nombre del cliente es obligatorio')
			.describe('Nombre completo del cliente (ej: "María Gómez")'),
		phone: z
			.string({ error: 'Falta el teléfono de contacto del cliente' })
			.trim()
			.min(4, 'El teléfono debe tener al menos 4 dígitos')
			.describe('Teléfono de contacto del cliente (para identificarlo rápido y evitar duplicados)'),
		email: z.string().trim().optional().nullable().describe('Email opcional del cliente'),
		notes: z.string().trim().optional().nullable().describe('Notas opcionales del cliente')
	})
	.describe('Esquema para registrar un Cliente en el negocio');

export const draftCustomerUpdateSchema = z
	.object({
		name: z.string().min(1).optional().describe('Nuevo nombre del cliente'),
		phone: z.string().trim().min(4).optional().describe('Nuevo teléfono de contacto'),
		email: z.string().trim().optional().nullable().describe('Email actualizado'),
		notes: z.string().trim().optional().nullable().describe('Notas actualizadas')
	})
	.refine((val) => Object.keys(val).length > 0, 'Debes indicar al menos un campo para actualizar')
	.describe('Esquema para actualizar un Cliente existente');

export const draftDeleteSchema = z
	.object({
		reason: z.string().optional().describe('Motivo opcional de eliminación')
	})
	.describe('Esquema para eliminar una entidad existente (requiere targetId en la entrada del borrador)');

export function getDraftZodSchema(entityType: DraftEntityType, action: DraftAction): z.ZodTypeAny {
	if (action === 'delete') {
		return draftDeleteSchema;
	}
	switch (entityType) {
		case 'item':
			return action === 'create' ? draftItemCreateSchema : draftItemUpdateSchema;
		case 'recipe_line':
			return action === 'create' ? draftRecipeLineCreateSchema : draftRecipeLineUpdateSchema;
		case 'sales_product':
			return action === 'create' ? draftSalesProductCreateSchema : draftSalesProductUpdateSchema;
		case 'order':
			return action === 'create' ? draftOrderCreateSchema : draftOrderUpdateSchema;
		case 'customer':
			return action === 'create' ? draftCustomerCreateSchema : draftCustomerUpdateSchema;
		case 'agent_flow':
			return action === 'create' ? draftAgentFlowCreateSchema : draftAgentFlowUpdateSchema;
	}
}

/**
 * Busca la descripción (.describe()) de un campo dentro del JSON Schema generado por Zod v4
 */
function lookupFieldDescription(jsonSchema: Record<string, any>, path: PropertyKey[]): string | undefined {
	let current: any = jsonSchema;
	for (const segment of path) {
		if (!current || typeof current !== 'object') return undefined;
		if (typeof segment === 'number') {
			current = current.items;
		} else if (current.properties && current.properties[String(segment)]) {
			current = current.properties[String(segment)];
		} else {
			return undefined;
		}
	}
	return typeof current?.description === 'string' ? current.description : undefined;
}

/**
 * Valida los datos parciales de una entrada del borrador contra su schema de Zod correspondiente,
 * e infiere automáticamente qué campos faltan o son inválidos junto con su explicación (.describe()).
 */
export function validateDraftEntryData(
	entityType: DraftEntityType,
	action: DraftAction,
	targetId: string | null | undefined,
	data: Record<string, any>
): {
	isValid: boolean;
	normalizedData: Record<string, any>;
	issues: DraftFieldIssue[];
} {
	const issues: DraftFieldIssue[] = [];

	if ((action === 'update' || action === 'delete') && !targetId?.trim()) {
		issues.push({
			field: 'targetId',
			message: `Para la acción "${action}" debes indicar el targetId (ID, código o nombre de la entidad existente en la base de datos).`,
			description: 'Identificador o código de la entidad existente que se desea modificar o eliminar'
		});
	}

	const schema = getDraftZodSchema(entityType, action);
	let jsonSchema: Record<string, any> = {};
	try {
		jsonSchema = z.toJSONSchema(schema) as Record<string, any>;
	} catch {
		jsonSchema = {};
	}

	const parsed = schema.safeParse(data ?? {});
	if (!parsed.success) {
		for (const issue of parsed.error.issues) {
			const fieldPath = issue.path.length > 0 ? issue.path.join('.') : 'root';
			const description = lookupFieldDescription(jsonSchema, issue.path);
			issues.push({
				field: fieldPath,
				message: issue.message,
				description
			});
		}
		return {
			isValid: false,
			normalizedData: data ?? {},
			issues
		};
	}

	return {
		isValid: issues.length === 0,
		normalizedData: (parsed.data as Record<string, any>) ?? data,
		issues
	};
}

/**
 * Devuelve el catálogo completo de JSON Schemas de todas las entidades que soporta el Borrador
 * para que cualquier agente (vía MCP o Chat) conozca los campos, tipos y descripciones.
 */
export function getAllDraftEntityJsonSchemas(): Record<
	DraftEntityType,
	{
		create: Record<string, any>;
		update: Record<string, any>;
	}
> {
	return {
		item: {
			create: z.toJSONSchema(draftItemCreateSchema) as Record<string, any>,
			update: z.toJSONSchema(draftItemUpdateSchema) as Record<string, any>
		},
		recipe_line: {
			create: z.toJSONSchema(draftRecipeLineCreateSchema) as Record<string, any>,
			update: z.toJSONSchema(draftRecipeLineUpdateSchema) as Record<string, any>
		},
		sales_product: {
			create: z.toJSONSchema(draftSalesProductCreateSchema) as Record<string, any>,
			update: z.toJSONSchema(draftSalesProductUpdateSchema) as Record<string, any>
		},
		order: {
			create: z.toJSONSchema(draftOrderCreateSchema) as Record<string, any>,
			update: z.toJSONSchema(draftOrderUpdateSchema) as Record<string, any>
		},
		customer: {
			create: z.toJSONSchema(draftCustomerCreateSchema) as Record<string, any>,
			update: z.toJSONSchema(draftCustomerUpdateSchema) as Record<string, any>
		},
		agent_flow: {
			create: z.toJSONSchema(draftAgentFlowCreateSchema) as Record<string, any>,
			update: z.toJSONSchema(draftAgentFlowUpdateSchema) as Record<string, any>
		}
	};
}
