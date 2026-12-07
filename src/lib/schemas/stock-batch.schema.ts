import { z } from 'zod';

const expiresAtField = z.preprocess(
	(val) => {
		if (val === '' || val === undefined || val === null) return null;
		if (typeof val === 'string') {
			const trimmed = val.trim();
			return trimmed === '' ? null : trimmed;
		}
		return val;
	},
	z
		.string()
		.refine(
			(val) => {
				const dateOnly = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
				if (dateOnly) {
					const year = Number(dateOnly[1]);
					const month = Number(dateOnly[2]);
					const day = Number(dateOnly[3]);
					const check = new Date(Date.UTC(year, month - 1, day));
					return (
						check.getUTCFullYear() === year &&
						check.getUTCMonth() === month - 1 &&
						check.getUTCDate() === day
					);
				}
				if (!/^\d{4}-\d{2}-\d{2}T/.test(val)) return false;
				return !Number.isNaN(new Date(val).getTime());
			},
			{
				message: 'La fecha de vencimiento debe tener un formato YYYY-MM-DD o ISO 8601 válido.'
			}
		)
		.nullable()
		.default(null)
);

export const addStockBatchSchema = z.object({
	businessId: z.string().optional(),
	id: z.string().min(1, 'El ID del ítem es requerido'),
	quantity: z.number().min(0.0001, 'La cantidad debe ser mayor a 0'),
	totalCost: z.number().min(0, 'El costo no puede ser negativo').default(0),
	supplier: z.string().optional().nullable(),
	notes: z.string().optional().nullable(),
	expiresAt: expiresAtField
});

export type AddStockBatchSchema = typeof addStockBatchSchema;
