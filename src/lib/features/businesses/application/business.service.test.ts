import { describe, expect, it, vi } from 'vitest';
import type { Business, UserBusinessMembership } from '../domain/business.entity';
import type { IBusinessRepository } from '../domain/business.repository';
import { BusinessService } from './business.service';

function createBusiness(overrides?: Partial<Business>): Business {
	return {
		id: 'biz-1',
		name: 'Panadería Test',
		slug: 'panaderia-test',
		description: 'Desc',
		whatsapp: '5491112345678',
		openingHours: '[]',
		settings: {
			currencySymbol: '$',
			timezone: 'America/Argentina/Buenos_Aires',
			operationalCosts: [{ id: 'op-1', name: 'Horno', type: 'passive', ratePerHour: 1000 }],
			notificationTopics: [
				{
					id: 'human_attention',
					slug: 'atencion-humana',
					name: 'Atención humana',
					color: 'indigo',
					priority: 'high',
					enabled: true
				}
			],
			integrations: {
				bot: {
					enabled: true,
					paymentInstructions: 'Alias previo'
				}
			},
			paymentMethods: [
				{
					id: 'cash',
					type: 'cash',
					name: 'Efectivo',
					enabled: true,
					confirmationMode: 'manual'
				}
			]
		},
		createdAt: new Date(),
		...overrides
	};
}

function createRepo(membership: UserBusinessMembership | null): IBusinessRepository {
	let currentBusiness = membership?.business ?? createBusiness();
	return {
		findBusinessesByUserId: vi.fn(async () => (membership ? [membership] : [])),
		findById: vi.fn(async () => (membership ? currentBusiness : null)),
		findByIdForUser: vi.fn(async () =>
			membership ? { ...membership, business: currentBusiness } : null
		),
		findBySlug: vi.fn(async () => (membership ? currentBusiness : null)),
		createForUser: vi.fn(),
		update: vi.fn(async (_businessId, input) => {
			currentBusiness = {
				...currentBusiness,
				...input
			};
			return currentBusiness;
		})
	};
}

describe('BusinessService.updateCommerceMethods', () => {
	it('updates only deliveryMethods while preserving paymentMethods and other settings', async () => {
		const business = createBusiness();
		const repo = createRepo({
			business,
			role: 'owner',
			permissions: [],
			isActive: true,
			joinedAt: new Date()
		});
		const service = new BusinessService(repo);

		const result = await service.updateCommerceMethods('user-1', business.id, {
			deliveryMethods: [
				{
					id: 'pickup',
					type: 'pickup',
					name: 'Retiro en sucursal',
					enabled: true,
					costMode: 'free',
					requiresAddress: false
				}
			]
		});

		expect(repo.update).toHaveBeenCalledTimes(1);
		const updateArgs = vi.mocked(repo.update).mock.calls[0][1];
		expect(updateArgs.settings?.currencySymbol).toBe('$');
		expect(updateArgs.settings?.operationalCosts).toHaveLength(1);
		expect(updateArgs.settings?.notificationTopics).toHaveLength(1);
		expect(updateArgs.settings?.integrations?.bot?.paymentInstructions).toBe('Alias previo');
		expect(updateArgs.settings?.paymentMethods).toEqual(business.settings?.paymentMethods);
		expect(result.deliveryMethods).toEqual([
			{
				id: 'pickup',
				type: 'pickup',
				name: 'Retiro en sucursal',
				enabled: true,
				costMode: 'free',
				requiresAddress: false
			}
		]);
		expect(result.paymentMethods).toEqual(business.settings?.paymentMethods);
	});

	it('enforces confirmationMode invariants when persisting paymentMethods', async () => {
		const business = createBusiness();
		const repo = createRepo({
			business,
			role: 'admin',
			permissions: [],
			isActive: true,
			joinedAt: new Date()
		});
		const service = new BusinessService(repo);

		const result = await service.updateCommerceMethods('user-1', business.id, {
			paymentMethods: [
				{
					id: 'bank_transfer',
					type: 'bank_transfer',
					name: 'Transferencia',
					enabled: true,
					confirmationMode: 'automatic',
					bankDetails: { alias: 'panaderia.mp' }
				},
				{
					id: 'payment_link',
					type: 'payment_link',
					name: 'Link de pago',
					enabled: true,
					confirmationMode: 'manual'
				},
				{
					id: 'mercadopago_checkout',
					type: 'mercadopago_checkout',
					name: 'Checkout MP',
					enabled: true,
					confirmationMode: 'manual'
				}
			]
		});

		expect(result.paymentMethods.find((m) => m.id === 'bank_transfer')?.confirmationMode).toBe(
			'manual'
		);
		expect(result.paymentMethods.find((m) => m.id === 'payment_link')?.confirmationMode).toBe(
			'automatic'
		);
		expect(
			result.paymentMethods.find((m) => m.id === 'mercadopago_checkout')?.confirmationMode
		).toBe('automatic');
	});

	it('rejects users without membership in the business', async () => {
		const repo = createRepo(null);
		const service = new BusinessService(repo);

		await expect(
			service.updateCommerceMethods('outsider', 'biz-1', { deliveryMethods: [] })
		).rejects.toThrow('No tienes permiso para editar este negocio.');
		expect(repo.update).not.toHaveBeenCalled();
	});
});
