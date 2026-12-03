import { z } from 'zod';
import { validateBusinessSlug } from '#lib/features/businesses/domain/slug';

export const operationalCostResourceSchema = z.object({
	id: z.string(),
	name: z.string().min(1, 'El nombre del recurso es requerido'),
	type: z.enum(['active', 'passive']),
	ratePerHour: z.number().min(0, 'La tarifa por hora no puede ser negativa')
});

const requiredBusinessSlugSchema = z.string().superRefine((val, ctx) => {
	const check = validateBusinessSlug(val);
	if (!check.valid) {
		ctx.addIssue({
			code: 'custom',
			message: check.error ?? 'El enlace de la tienda no es válido'
		});
	}
});

const optionalBusinessSlugSchema = z
	.string()
	.optional()
	.default('')
	.superRefine((val, ctx) => {
		if (!val || !val.trim()) return;
		const check = validateBusinessSlug(val);
		if (!check.valid) {
			ctx.addIssue({
				code: 'custom',
				message: check.error ?? 'El enlace de la tienda no es válido'
			});
		}
	});

export const createBusinessSchema = z.object({
	name: z.string().min(2, 'El nombre comercial debe tener al menos 2 caracteres'),
	slug: requiredBusinessSlugSchema,
	description: z.string().min(1, 'La descripción del negocio es obligatoria'),
	whatsapp: z.string().min(1, 'El número de WhatsApp es obligatorio'),
	openingHours: z.string().min(1, 'Los horarios de atención son obligatorios'),
	timezone: z.string().optional().default('')
});

export const updateBusinessSchema = z.object({
	businessId: z.string().optional(),
	name: z.string().min(2, 'El nombre comercial debe tener al menos 2 caracteres'),
	slug: optionalBusinessSlugSchema,
	description: z.string().optional().default(''),
	whatsapp: z.string().optional().default(''),
	openingHours: z.string().optional().default(''),
	settings: z.record(z.string(), z.any()).optional()
});

export type CreateBusinessSchema = typeof createBusinessSchema;
export type UpdateBusinessSchema = typeof updateBusinessSchema;
