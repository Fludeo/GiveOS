import { describe, expect, it, vi } from 'vitest';
import { createDomainEventBus } from './event-bus';

describe('DomainEventBus', () => {
	it('entrega eventos tipados y permite desuscribirse', async () => {
		const bus = createDomainEventBus();
		const received: string[] = [];

		const unsubscribe = bus.on('order.unconfirmed_created', (payload) => {
			received.push(payload.orderNumber);
		});

		await bus.emit('order.unconfirmed_created', {
			businessId: 'biz-1',
			orderNumber: 'ORD-0042',
			customerName: 'Ana',
			totalAmount: 1500
		});
		unsubscribe();
		await bus.emit('order.unconfirmed_created', {
			businessId: 'biz-1',
			orderNumber: 'ORD-0043',
			customerName: 'Luis',
			totalAmount: 2000
		});

		expect(received).toEqual(['ORD-0042']);
	});

	it('aísla errores de un listener para no interrumpir a los demás', async () => {
		const bus = createDomainEventBus();
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const secondListener = vi.fn();

		bus.on('order.unconfirmed_created', () => {
			throw new Error('push falló');
		});
		bus.on('order.unconfirmed_created', secondListener);

		await expect(
			bus.emit('order.unconfirmed_created', {
				businessId: 'biz-1',
				orderNumber: 'ORD-0001',
				customerName: 'Test',
				totalAmount: 100
			})
		).resolves.toBeUndefined();

		expect(secondListener).toHaveBeenCalledTimes(1);
		warnSpy.mockRestore();
	});
});
