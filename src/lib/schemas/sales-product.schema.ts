import { z } from 'zod';

export const salesProductComponentSchema = z
	.object({
		itemId: z
			.string()
			.min(1, 'El item es requerido')
			.describe('ID, código o referencia temporal del ítem de inventario (Insumo o Elaboración) que compone este producto de venta'),
		quantity: z
			.number()
			.min(0.001, 'La cantidad debe ser mayor a 0')
			.describe('Cantidad del ítem de inventario que se descuenta por cada unidad vendida de este producto comercial')
	})
	.describe('Componente de inventario vinculado al producto de venta');

export const priceTierSchema = z
	.object({
		minQuantity: z
			.number()
			.min(2, 'La cantidad mínima es 2')
			.describe('Cantidad mínima de unidades para activar el descuento o precio mayorista'),
		type: z
			.enum(['percentage', 'fixed_price'])
			.describe('Tipo de beneficio: "percentage" (porcentaje de descuento) o "fixed_price" (precio unitario fijo)'),
		value: z
			.number()
			.min(0, 'El valor no puede ser negativo')
			.describe('Valor del porcentaje de descuento o del precio unitario fijo')
	})
	.describe('Escala de precios por cantidad');

export const productOptionStockComponentSchema = z.object({
	itemId: z.string().min(1, 'El insumo es requerido'),
	quantity: z.coerce.number().min(0.001, 'La cantidad debe ser mayor a 0')
});

export const productOptionChoiceSchema = z.object({
	id: z.string().min(1),
	label: z.string().min(1, 'El nombre de la opción es requerido'),
	price: z.coerce.number().default(0),
	isDefault: z.boolean().optional(),
	isActive: z.boolean().optional(),
	stockComponents: z
		.array(productOptionStockComponentSchema)
		.nullable()
		.optional()
		.transform((v) => v ?? undefined),
	directStock: z.coerce.number().min(0).nullable().optional(),
	directCost: z.coerce.number().min(0).nullable().optional()
});

export const productOptionGroupSchema = z.discriminatedUnion('type', [
	z.object({
		id: z.string().min(1),
		name: z.string().min(1, 'El nombre del grupo es requerido'),
		type: z.literal('single_select'),
		required: z.boolean().default(false),
		enabled: z.boolean().optional(),
		priceMode: z.enum(['add', 'override']).default('add'),
		stockMode: z.enum(['add', 'replace']).default('add'),
		options: z.array(productOptionChoiceSchema).default([])
	}),
	z.object({
		id: z.string().min(1),
		name: z.string().min(1, 'El nombre del grupo es requerido'),
		type: z.literal('multi_select'),
		required: z.boolean().default(false),
		enabled: z.boolean().optional(),
		minSelections: z.coerce
			.number()
			.int()
			.min(0)
			.nullable()
			.optional()
			.transform((v) => v ?? undefined),
		maxSelections: z.coerce
			.number()
			.int()
			.min(1)
			.nullable()
			.optional()
			.transform((v) => v ?? undefined),
		options: z.array(productOptionChoiceSchema).default([])
	}),
	z.object({
		id: z.string().min(1),
		name: z.string().min(1, 'El nombre del grupo es requerido'),
		type: z.literal('text_input'),
		required: z.boolean().default(false),
		enabled: z.boolean().optional(),
		inputType: z
			.enum(['text', 'textarea', 'number'])
			.nullable()
			.optional()
			.transform((v) => v ?? undefined),
		placeholder: z
			.string()
			.nullable()
			.optional()
			.transform((v) => v ?? undefined),
		maxLength: z.coerce
			.number()
			.int()
			.min(1)
			.nullable()
			.optional()
			.transform((v) => v ?? undefined),
		priceDelta: z.coerce
			.number()
			.min(0)
			.nullable()
			.optional()
			.transform((v) => v ?? undefined)
	})
]);

export const createSalesProductSchema = z
	.object({
		businessId: z.string().optional().describe('ID del negocio'),
		code: z.string().optional().describe('Código opcional del producto comercial (ej: PRD-001)'),
		name: z
			.string()
			.min(1, 'El nombre comercial es requerido')
			.describe('Nombre comercial visible para el cliente en el catálogo y pedidos'),
		description: z
			.string()
			.optional()
			.nullable()
			.describe('Descripción comercial del producto para clientes y bot de ventas'),
		salePrice: z
			.number()
			.min(0, 'El precio no puede ser negativo')
			.describe('Precio de venta al público por unidad'),
		isShortcut: z
			.boolean()
			.default(false)
			.describe('Si se muestra como acceso rápido en la pantalla de toma de pedidos'),
		defaultFulfillmentMode: z
			.enum(['stock', 'jit'])
			.default('stock')
			.describe('Modo por defecto en órdenes cuando tiene ítems de inventario asociados: stock o jit'),
		directStock: z
			.number()
			.min(0, 'El stock no puede ser negativo')
			.nullable()
			.optional()
			.describe('Stock directo opcional cuando el producto no está vinculado a ítems de inventario'),
		directCost: z
			.number()
			.min(0, 'El costo no puede ser negativo')
			.nullable()
			.optional()
			.describe('Precio de costo unitario opcional cuando el producto no está vinculado a ítems de inventario'),
		components: z
			.array(salesProductComponentSchema)
			.default([])
			.describe('Lista opcional de ítems de inventario o elaboraciones que componen este producto de venta'),
		pricingTiers: z
			.array(priceTierSchema)
			.default([])
			.describe('Escalas opcionales de descuento por cantidad'),
		optionGroups: z
			.array(productOptionGroupSchema)
			.default([])
			.describe('Grupos de opciones/variantes y campos de entrada configurables')
	})
	.describe('Esquema para crear un Producto de Venta en el catálogo comercial');

export const updateSalesProductSchema = z.object({
	id: z.string().optional(),
	businessId: z.string().optional(),
	name: z.string().min(1, 'El nombre comercial es requerido'),
	description: z.string().optional().nullable(),
	salePrice: z.number().min(0, 'El precio no puede ser negativo'),
	isActive: z.boolean().default(true),
	isShortcut: z.boolean().default(false),
	defaultFulfillmentMode: z.enum(['stock', 'jit']).default('stock'),
	directStock: z.number().min(0, 'El stock no puede ser negativo').nullable().optional(),
	directCost: z.number().min(0, 'El costo no puede ser negativo').nullable().optional(),
	components: z.array(salesProductComponentSchema).default([]),
	pricingTiers: z.array(priceTierSchema).default([]),
	optionGroups: z.array(productOptionGroupSchema).default([])
});

export type CreateSalesProductSchema = typeof createSalesProductSchema;
export type UpdateSalesProductSchema = typeof updateSalesProductSchema;
