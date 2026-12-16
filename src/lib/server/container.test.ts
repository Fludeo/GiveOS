import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env', () => ({
	dev: false
}));

vi.mock('$app/env/private', () => ({
	WHATSAPP_PROVIDER: 'zernio',
	VAPID_PRIVATE_KEY: '',
	VAPID_PUBLIC_KEY: '',
	VAPID_SUBJECT: ''
}));

vi.mock('$app/server', () => ({
	getRequestEvent: vi.fn()
}));

vi.mock('#lib/features/integrations/whatsapp/application/whatsapp-session-manager', () => ({
	getWhatsAppSessionManager: vi.fn(() => ({ channelId: 'whatsapp' }))
}));

vi.mock('#lib/features/integrations/zernio/application/zernio-whatsapp.adapter', () => ({
	getZernioWhatsAppAdapter: vi.fn(() => ({ channelId: 'whatsapp' }))
}));

import {
	createAppContainer,
	getAppEnvironment,
	getServices,
	resetServicesSingleton
} from './container';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import { passthroughTransactionRunner } from '#lib/shared/kernel';

describe('createAppContainer (Composition Root Lazy)', () => {
	it('solo instancia los servicios accedidos sin tocar DB ni chat/orders si no se piden', () => {
		const fakeDb = {} as any;
		const fakeBusinessRepo = { findById: vi.fn() } as unknown as IBusinessRepository;
		const fakeOrderRepo = {
			findSalesProductsByBusiness: vi.fn()
		} as any;
		const fakeChatService = { registerChannelAdapter: vi.fn() } as any;

		const container = createAppContainer({
			db: fakeDb,
			businessRepository: fakeBusinessRepo,
			orderRepository: fakeOrderRepo,
			chatService: fakeChatService,
			transactionRunner: passthroughTransactionRunner
		});

		// Desestructuramos solo businessService
		const { businessService } = container;
		expect(businessService).toBeDefined();

		// Verificar que orderRepository y chatService no fueron invocados
		expect(fakeOrderRepo.findSalesProductsByBusiness).not.toHaveBeenCalled();
		expect(fakeChatService.registerChannelAdapter).not.toHaveBeenCalled();
	});

	it('conecta order.unconfirmed_created en eventBus hacia pushNotificationService', async () => {
		const notifyUnconfirmedOrder = vi.fn(async () => {});
		const container = createAppContainer({
			db: {} as any,
			pushNotificationService: { notifyUnconfirmedOrder }
		});

		await container.eventBus.emit('order.unconfirmed_created', {
			businessId: 'biz-1',
			orderNumber: 'ORD-0099',
			customerName: 'Sofía',
			totalAmount: 5000,
			customerPhone: '5491112345678'
		});

		expect(notifyUnconfirmedOrder).toHaveBeenCalledTimes(1);
		expect(notifyUnconfirmedOrder).toHaveBeenCalledWith({
			businessId: 'biz-1',
			orderNumber: 'ORD-0099',
			customerName: 'Sofía',
			totalAmount: 5000,
			customerPhone: '5491112345678'
		});
	});

	it('en staging/producción (!dev) getServices() reutiliza el mismo singleton lazy y getAppEnvironment() distingue staging vs production', () => {
		resetServicesSingleton();
		const prevNodeEnv = process.env.NODE_ENV;
		const prevBranch = process.env.COOLIFY_BRANCH;

		try {
			process.env.NODE_ENV = 'staging';
			expect(getAppEnvironment()).toBe('staging');

			process.env.NODE_ENV = 'production';
			delete process.env.COOLIFY_BRANCH;
			expect(getAppEnvironment()).toBe('production');

			process.env.COOLIFY_BRANCH = 'staging';
			expect(getAppEnvironment()).toBe('staging');

			const first = getServices();
			const second = getServices();
			expect(first).toBe(second);
		} finally {
			resetServicesSingleton();
			if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = prevNodeEnv;
			if (prevBranch === undefined) delete process.env.COOLIFY_BRANCH;
			else process.env.COOLIFY_BRANCH = prevBranch;
		}
	});
});
