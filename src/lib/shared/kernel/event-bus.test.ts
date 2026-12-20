import { describe, expect, it, vi } from 'vitest';
import { createDomainEventBus } from './event-bus';

describe('DomainEventBus', () => {
	it('entrega eventos tipados y permite desuscribirse', async () => {
		const bus = createDomainEventBus();
		const received: string[] = [];

		const unsubscribe = bus.on('messaging.custom_notification', (payload) => {
			received.push(payload.topicId);
		});

		await bus.emit('messaging.custom_notification', {
			businessId: 'biz-1',
			customerPhone: '5491112345678',
			senderName: 'Ana',
			topicId: 'atencion-humana',
			topicName: 'Atención humana',
			priority: 'high',
			message: 'Necesita ayuda'
		});
		unsubscribe();
		await bus.emit('messaging.custom_notification', {
			businessId: 'biz-1',
			customerPhone: '5491112345678',
			senderName: 'Luis',
			topicId: 'reclamo',
			topicName: 'Reclamo',
			priority: 'normal',
			message: 'Consulta'
		});

		expect(received).toEqual(['atencion-humana']);
	});

	it('aísla errores de un listener para no interrumpir a los demás', async () => {
		const bus = createDomainEventBus();
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const secondListener = vi.fn();

		bus.on('messaging.custom_notification', () => {
			throw new Error('push falló');
		});
		bus.on('messaging.custom_notification', secondListener);

		await expect(
			bus.emit('messaging.custom_notification', {
				businessId: 'biz-1',
				customerPhone: '5491112345678',
				senderName: 'Test',
				topicId: 'presupuesto',
				topicName: 'Presupuesto',
				priority: 'normal',
				message: 'Pedido de presupuesto'
			})
		).resolves.toBeUndefined();

		expect(secondListener).toHaveBeenCalledTimes(1);
		warnSpy.mockRestore();
	});
});
