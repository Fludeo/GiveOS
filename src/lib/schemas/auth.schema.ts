import { z } from 'zod';

export const loginSchema = z.object({
	email: z.string().email('Ingresa un correo electrónico válido'),
	password: z.string().min(1, 'La contraseña es requerida')
});

export const staffLoginSchema = z.object({
	businessSlug: z.string().trim().min(1, 'Ingresa el código o enlace de la tienda'),
	username: z.string().trim().min(1, 'Ingresa tu usuario'),
	password: z.string().min(1, 'La contraseña es requerida')
});

export const registerSchema = z.object({
	name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres'),
	email: z.string().email('Ingresa un correo electrónico válido'),
	password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres')
});

export type LoginSchema = typeof loginSchema;
export type StaffLoginSchema = typeof staffLoginSchema;
export type RegisterSchema = typeof registerSchema;
