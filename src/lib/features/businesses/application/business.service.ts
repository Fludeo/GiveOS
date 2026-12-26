import {
	parseWeeklySchedule,
	validateWeeklySchedule,
	type Business,
	type BusinessSettings,
	type CreateBusinessForUserInput,
	type UpdateBusinessInput,
	type UserBusinessMembership
} from '../domain/business.entity';
import {
	getEffectiveDeliveryMethods,
	getEffectivePaymentMethods,
	sanitizeDeliveryMethods,
	sanitizePaymentMethods,
	type DeliveryMethod,
	type PaymentMethod
} from '../domain/commerce-methods.entity';
import type { IBusinessRepository } from '../domain/business.repository';
import {
	SLUG_MAX_LENGTH,
	slugifyBusinessName,
	validateBusinessSlug,
	type SlugAvailabilityResult
} from '../domain/slug';

function isUniqueConstraintError(err: unknown): boolean {
	if (!err || typeof err !== 'object') return false;
	const candidate = err as { code?: string; cause?: { code?: string }; message?: string };
	if (candidate.code === '23505' || candidate.cause?.code === '23505') return true;
	const msg = candidate.message?.toLowerCase() ?? '';
	return msg.includes('businesses_slug_unique') || msg.includes('duplicate key');
}

export interface BusinessServiceDeps {
	assertCanCreateBusiness?: (userId: string) => Promise<void>;
	ensureBusinessLinkedToAccount?: (
		userId: string,
		businessId: string,
		businessName: string
	) => Promise<void>;
}

export class BusinessService {
	constructor(
		private readonly businessRepo: IBusinessRepository,
		private readonly deps: BusinessServiceDeps = {}
	) {}

	async listUserBusinesses(userId: string): Promise<UserBusinessMembership[]> {
		return this.businessRepo.findBusinessesByUserId(userId);
	}

	async findBySlug(slug: string): Promise<Business | null> {
		const validation = validateBusinessSlug(slug);
		if (!validation.valid) return null;
		return this.businessRepo.findBySlug(validation.normalized);
	}

	async checkSlugAvailability(
		rawSlug: string,
		excludeBusinessId?: string | null
	): Promise<SlugAvailabilityResult> {
		const validation = validateBusinessSlug(rawSlug);
		if (!validation.valid) {
			const suggestion =
				validation.reason === 'reserved'
					? await this.findNextAvailableSlug(`${validation.normalized}-tienda`, excludeBusinessId)
					: undefined;
			return {
				available: false,
				normalized: validation.normalized,
				reason: validation.reason === 'reserved' ? 'reserved' : 'invalid',
				message: validation.error ?? 'El slug no es válido.',
				suggestion
			};
		}

		const existing = await this.businessRepo.findBySlug(validation.normalized);
		if (existing && existing.id !== excludeBusinessId) {
			const suggestion = await this.findNextAvailableSlug(validation.normalized, excludeBusinessId);
			return {
				available: false,
				normalized: validation.normalized,
				reason: 'taken',
				message: 'Este enlace ya está en uso por otra tienda.',
				suggestion
			};
		}

		return {
			available: true,
			normalized: validation.normalized,
			reason: 'available',
			message: '¡Disponible!'
		};
	}

	private async findNextAvailableSlug(
		baseSlug: string,
		excludeBusinessId?: string | null
	): Promise<string | undefined> {
		const cleanBase = slugifyBusinessName(baseSlug);
		if (!cleanBase) return undefined;

		for (let suffix = 2; suffix <= 20; suffix++) {
			const suffixText = `-${suffix}`;
			const truncatedBase = cleanBase
				.slice(0, SLUG_MAX_LENGTH - suffixText.length)
				.replace(/-+$/g, '');
			const candidate = `${truncatedBase}${suffixText}`;
			const check = validateBusinessSlug(candidate);
			if (!check.valid) continue;

			const existing = await this.businessRepo.findBySlug(check.normalized);
			if (!existing || existing.id === excludeBusinessId) {
				return check.normalized;
			}
		}

		return undefined;
	}

	async getActiveBusinessForUser(
		userId: string,
		requestedBusinessId?: string | null
	): Promise<Business | null> {
		const memberships = await this.businessRepo.findBusinessesByUserId(userId);
		if (memberships.length === 0) return null;

		if (requestedBusinessId) {
			const match = memberships.find((m) => m.business.id === requestedBusinessId);
			if (match) return match.business;
		}

		return memberships[0].business;
	}

	async createBusinessForUser(input: CreateBusinessForUserInput): Promise<UserBusinessMembership> {
		if (!input.name.trim()) {
			throw new Error('El nombre del negocio es obligatorio.');
		}

		const slugCheck = await this.checkSlugAvailability(input.slug);
		if (!slugCheck.available) {
			throw new Error(slugCheck.message);
		}

		if (!input.description.trim()) {
			throw new Error('La descripción del negocio es obligatoria.');
		}
		if (!input.whatsapp.trim()) {
			throw new Error('El número de WhatsApp es obligatorio.');
		}
		if (!input.openingHours.trim()) {
			throw new Error('Los horarios de atención son obligatorios.');
		}

		const parsedSchedule = parseWeeklySchedule(input.openingHours);
		if (parsedSchedule) {
			const scheduleError = validateWeeklySchedule(parsedSchedule);
			if (scheduleError) {
				throw new Error(scheduleError);
			}
		}

		if (this.deps.assertCanCreateBusiness) {
			await this.deps.assertCanCreateBusiness(input.userId);
		}

		try {
			const membership = await this.businessRepo.createForUser({
				...input,
				slug: slugCheck.normalized
			});
			if (this.deps.ensureBusinessLinkedToAccount) {
				await this.deps.ensureBusinessLinkedToAccount(
					input.userId,
					membership.business.id,
					membership.business.name
				);
			}
			return membership;
		} catch (err) {
			if (isUniqueConstraintError(err)) {
				throw new Error('Este enlace ya está en uso por otra tienda. Elegí otro.');
			}
			throw err;
		}
	}

	async updateBusinessForUser(
		userId: string,
		businessId: string,
		input: UpdateBusinessInput
	): Promise<Business> {
		const membership = await this.businessRepo.findByIdForUser(businessId, userId);
		if (!membership) {
			throw new Error('No tienes permiso para editar este negocio.');
		}

		if (input.name !== undefined && !input.name.trim()) {
			throw new Error('El nombre del negocio es obligatorio.');
		}

		let normalizedSlug: string | undefined;
		if (input.slug !== undefined && input.slug !== null && input.slug.trim() !== '') {
			const slugCheck = await this.checkSlugAvailability(input.slug, businessId);
			if (!slugCheck.available) {
				throw new Error(slugCheck.message);
			}
			normalizedSlug = slugCheck.normalized;
		}

		if (input.description !== undefined && !input.description.trim()) {
			throw new Error('La descripción del negocio es obligatoria.');
		}
		if (input.whatsapp !== undefined && !input.whatsapp.trim()) {
			throw new Error('El número de WhatsApp es obligatorio.');
		}
		if (input.openingHours !== undefined) {
			if (!input.openingHours.trim()) {
				throw new Error('Los horarios de atención son obligatorios.');
			}
			const parsedSchedule = parseWeeklySchedule(input.openingHours);
			if (parsedSchedule) {
				const scheduleError = validateWeeklySchedule(parsedSchedule);
				if (scheduleError) {
					throw new Error(scheduleError);
				}
			}
		}

		try {
			const updated = await this.businessRepo.update(businessId, {
				...input,
				...(normalizedSlug !== undefined ? { slug: normalizedSlug } : {})
			});
			if (!updated) {
				throw new Error('No se pudo actualizar el negocio.');
			}
			return updated;
		} catch (err) {
			if (isUniqueConstraintError(err)) {
				throw new Error('Este enlace ya está en uso por otra tienda. Elegí otro.');
			}
			throw err;
		}
	}

	async updateCommerceMethods(
		userId: string,
		businessId: string,
		input: {
			deliveryMethods?: unknown[];
			paymentMethods?: unknown[];
		}
	): Promise<{
		deliveryMethods: DeliveryMethod[];
		paymentMethods: PaymentMethod[];
	}> {
		const membership = await this.businessRepo.findByIdForUser(businessId, userId);
		if (!membership) {
			throw new Error('No tienes permiso para editar este negocio.');
		}

		const existingSettings: BusinessSettings = membership.business.settings ?? {};
		const nextSettings: BusinessSettings = {
			...existingSettings,
			...(input.deliveryMethods !== undefined
				? { deliveryMethods: sanitizeDeliveryMethods(input.deliveryMethods) }
				: {}),
			...(input.paymentMethods !== undefined
				? { paymentMethods: sanitizePaymentMethods(input.paymentMethods) }
				: {})
		};

		const updated = await this.businessRepo.update(businessId, { settings: nextSettings });
		if (!updated) {
			throw new Error('No se pudieron actualizar los métodos de entrega y pago.');
		}

		return {
			deliveryMethods: getEffectiveDeliveryMethods(updated.settings),
			paymentMethods: getEffectivePaymentMethods(updated.settings)
		};
	}
}
