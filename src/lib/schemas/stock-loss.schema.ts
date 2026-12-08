import { z } from 'zod';

export const MANUAL_STOCK_LOSS_REASONS = [
	'expired',
	'damaged',
	'production_error',
	'leftover',
	'quality',
	'other'
] as const;

export type ManualStockLossReason = (typeof MANUAL_STOCK_LOSS_REASONS)[number];

export const discardStockSchema = z.object({
	itemId: z.string().trim().min(1, 'El ítem es obligatorio'),
	batchId: z.preprocess(
		(val) => {
			if (val === '' || val === undefined || val === null) return null;
			const trimmed = String(val).trim();
			return trimmed.length > 0 ? trimmed : null;
		},
		z.string().nullable().optional()
	),
	quantity: z.preprocess(
		(val) => {
			if (val === '' || val === undefined || val === null) return undefined;
			if (typeof val === 'string') {
				const normalized = val.trim().replace(',', '.');
				return normalized === '' ? undefined : Number(normalized);
			}
			return Number(val);
		},
		z
			.number({ error: 'La cantidad debe ser un número válido' })
			.positive('La cantidad a descartar debe ser mayor a 0')
	),
	reason: z.enum(MANUAL_STOCK_LOSS_REASONS, {
		error: 'Selecciona un motivo de descarte válido'
	}),
	notes: z.preprocess(
		(val) => {
			if (val === undefined || val === null) return undefined;
			const trimmed = String(val).trim();
			return trimmed.length > 0 ? trimmed : undefined;
		},
		z.string().max(500, 'Las notas no pueden superar los 500 caracteres').optional()
	),
	skipCostImpact: z.preprocess(
		(val) => val === true || val === 'true' || val === 'on' || val === '1',
		z.boolean().default(false)
	)
});

export type DiscardStockInput = z.infer<typeof discardStockSchema>;
export type DiscardStockSchema = typeof discardStockSchema;
