import { z } from 'zod';
import {
	LOT_SIZING_MODES,
	REPLENISHMENT_MODES,
	SHELF_LIFE_POLICIES,
	UNITS_OF_MEASURE
} from '#lib/features/items/domain/item.entity';

const shelfLifePolicyField = z
	.enum(SHELF_LIFE_POLICIES)
	.default('none')
	.describe(
		'Política de vida útil: "none" (sin vencimiento), "immediate" (uso inmediato, sin stock), "hours" (horas), "end_of_day" (fin del día), "days" (días)'
	);

const shelfLifeValueField = z.preprocess(
	(val) => {
		if (val === '' || val === undefined || val === null) return null;
		const num = Number(val);
		return Number.isFinite(num) ? num : val;
	},
	z
		.number({ error: 'La duración de vida útil debe ser un número válido' })
		.positive('La duración de vida útil debe ser mayor a 0')
		.nullable()
		.default(null)
		.describe('Valor numérico de vida útil (horas para "hours", días para "days", null en otros casos)')
);

function validateShelfLife(
	val: { shelfLifePolicy?: string; shelfLifeValue?: number | null },
	ctx: z.RefinementCtx
) {
	if (val.shelfLifePolicy === 'hours' || val.shelfLifePolicy === 'days') {
		if (val.shelfLifeValue === null || val.shelfLifeValue === undefined || val.shelfLifeValue <= 0) {
			ctx.addIssue({
				code: 'custom',
				path: ['shelfLifeValue'],
				message:
					val.shelfLifePolicy === 'hours'
						? 'Indica la cantidad de horas de vida útil (mayor a 0).'
						: 'Indica la cantidad de días de vida útil (mayor a 0).'
			});
		}
	}
}

const optionalPositiveNumberField = z.preprocess(
	(val) => {
		if (val === '' || val === undefined || val === null) return null;
		const num = Number(val);
		return Number.isFinite(num) ? num : val;
	},
	z
		.number({ error: 'Debe ser un número válido' })
		.positive('Debe ser mayor a 0')
		.nullable()
		.default(null)
);

function validateLotSizing(
	val: {
		lotSizingMode?: string;
		batchStep?: number | null;
		minBatchQuantity?: number | null;
	},
	ctx: z.RefinementCtx
) {
	if (val.lotSizingMode === 'min_plus_step') {
		if (
			val.minBatchQuantity !== null &&
			val.minBatchQuantity !== undefined &&
			val.minBatchQuantity <= 0
		) {
			ctx.addIssue({
				code: 'custom',
				path: ['minBatchQuantity'],
				message: 'La cantidad mínima debe ser mayor a 0.'
			});
		}
	}
	if (val.batchStep !== null && val.batchStep !== undefined && val.batchStep <= 0) {
		ctx.addIssue({
			code: 'custom',
			path: ['batchStep'],
			message: 'El paso de lote debe ser mayor a 0.'
		});
	}
}

export const createItemSchema = z
	.object({
		businessId: z.string().optional().describe('ID del negocio (se resuelve automáticamente en sesión)'),
		name: z
			.string()
			.min(1, 'El nombre del artículo es requerido')
			.describe('Nombre del artículo de inventario (ej: Harina 0000, Bizcochuelo de Vainilla)'),
		replenishmentMode: z
			.enum(REPLENISHMENT_MODES)
			.default('buy')
			.describe('Cómo se obtiene el artículo: "buy" (Compra), "make" (Producción) o "both" (Ambos)'),
		baseUnit: z
			.enum(UNITS_OF_MEASURE as unknown as [string, ...string[]])
			.describe('Unidad de medida base del inventario: "g" (gramos), "kg" (kilogramos), "ml" (mililitros), "l" (litros), "unit" (unidades)'),
		referenceCost: z
			.number()
			.min(0, 'El costo no puede ser negativo')
			.default(0)
			.describe('Costo de compra de referencia (correspondiente a purchaseQuantity)'),
		purchaseQuantity: z
			.number()
			.min(0.0001, 'La cantidad de compra debe ser mayor a 0')
			.default(1)
			.describe('Cantidad de compra a la que corresponde el referenceCost (ej: 1 si el costo es por 1 kg, o 1000 si baseUnit es g y el costo es por 1000 g)'),
		yieldQuantity: z
			.number()
			.min(0.0001, 'El rendimiento debe ser mayor a 0')
			.default(1)
			.describe('Rendimiento base matemático de la receta (no bloquea cantidades menores)'),
		currentStock: z
			.number()
			.min(0, 'El stock no puede ser negativo')
			.default(0)
			.describe('Stock disponible inicial expresado en baseUnit'),
		minStock: z
			.number()
			.min(0, 'El stock mínimo no puede ser negativo')
			.default(0)
			.describe('Stock mínimo de seguridad / vidriera expresado en baseUnit'),
		prepTimeMinutes: z
			.number()
			.min(0)
			.default(0)
			.describe('Minutos de trabajo activo de preparación'),
		passiveTimeMinutes: z
			.number()
			.min(0)
			.default(0)
			.describe('Minutos de tiempo pasivo como horneado, reposo o frío'),
		isPrepTimeScalable: z
			.boolean()
			.default(false)
			.describe('Compatibilidad legacy: si el lote es divisible/exacto'),
		lotSizingMode: z
			.enum(LOT_SIZING_MODES)
			.default('batch_multiple')
			.describe('Regla de loteo: "batch_multiple" (múltiplo de tanda), "exact" (cantidad exacta), "min_plus_step" (mínimo + paso)'),
		batchStep: optionalPositiveNumberField.describe(
			'Paso de incremento del lote (si se omite, usa yieldQuantity)'
		),
		minBatchQuantity: optionalPositiveNumberField.describe(
			'Cantidad mínima de lote (solo aplica a "min_plus_step")'
		),
		isPhantom: z
			.boolean()
			.default(false)
			.describe('Si true, sub-receta al vuelo (fantasma): no se stockea ni genera orden de producción propia'),
		shelfLifePolicy: shelfLifePolicyField,
		shelfLifeValue: shelfLifeValueField,
		notes: z
			.string()
			.optional()
			.nullable()
			.describe('Notas adicionales, marca sugerida o instrucciones de preparación')
	})
	.superRefine(validateShelfLife)
	.superRefine(validateLotSizing)
	.describe('Esquema para crear un artículo de inventario');

export const updateItemSchema = z
	.object({
		businessId: z.string().optional(),
		id: z.string().min(1, 'El ID del artículo es requerido'),
		name: z.string().min(1, 'El nombre del artículo es requerido'),
		replenishmentMode: z.enum(REPLENISHMENT_MODES).optional(),
		baseUnit: z.enum(UNITS_OF_MEASURE as unknown as [string, ...string[]]).optional(),
		referenceCost: z.number().min(0, 'El costo no puede ser negativo').default(0),
		purchaseQuantity: z.number().min(0.0001, 'La cantidad de compra debe ser mayor a 0').default(1),
		yieldQuantity: z.number().min(0.0001, 'El rendimiento debe ser mayor a 0').default(1),
		minStock: z.number().min(0, 'El stock mínimo no puede ser negativo').default(0),
		prepTimeMinutes: z.number().min(0).default(0),
		passiveTimeMinutes: z.number().min(0).default(0),
		isPrepTimeScalable: z.boolean().default(false),
		lotSizingMode: z.enum(LOT_SIZING_MODES).optional(),
		batchStep: optionalPositiveNumberField,
		minBatchQuantity: optionalPositiveNumberField,
		isPhantom: z.boolean().optional(),
		shelfLifePolicy: shelfLifePolicyField,
		shelfLifeValue: shelfLifeValueField,
		notes: z.string().optional().nullable()
	})
	.superRefine(validateShelfLife)
	.superRefine(validateLotSizing);

export type CreateItemSchema = typeof createItemSchema;
export type UpdateItemSchema = typeof updateItemSchema;
export { addStockBatchSchema, type AddStockBatchSchema } from './stock-batch.schema';
