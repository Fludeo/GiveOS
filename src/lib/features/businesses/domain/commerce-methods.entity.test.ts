import { describe, expect, it } from 'vitest';
import {
	DEFAULT_DELIVERY_METHODS,
	DEFAULT_PAYMENT_METHODS,
	formatBankDetailsSummary,
	formatDeliveryCostLabel,
	formatDeliveryMethodsForBot,
	formatPaymentMethodsForBot,
	getEffectiveDeliveryMethods,
	getEffectivePaymentMethods,
	getEnabledDeliveryMethods,
	getEnabledPaymentMethods,
	resolvePaymentConfirmationMode,
	sanitizeDeliveryMethods,
	sanitizePaymentMethods
} from './commerce-methods.entity';

describe('commerce-methods.entity', () => {
	describe('defaults and empty arrays', () => {
		it('returns default delivery and payment methods when settings is null or undefined', () => {
			expect(getEffectiveDeliveryMethods(null)).toEqual(DEFAULT_DELIVERY_METHODS);
			expect(getEffectiveDeliveryMethods(undefined)).toEqual(DEFAULT_DELIVERY_METHODS);
			expect(getEffectivePaymentMethods(null)).toEqual(DEFAULT_PAYMENT_METHODS);
			expect(getEffectivePaymentMethods(undefined)).toEqual(DEFAULT_PAYMENT_METHODS);
		});

		it('returns cloned defaults so mutating result does not mutate constants', () => {
			const deliveries = getEffectiveDeliveryMethods(null);
			deliveries[0].enabled = false;
			expect(DEFAULT_DELIVERY_METHODS[0].enabled).toBe(true);

			const payments = getEffectivePaymentMethods(null);
			payments[0].enabled = false;
			expect(DEFAULT_PAYMENT_METHODS[0].enabled).toBe(true);
		});

		it('respects explicit empty arrays', () => {
			expect(getEffectiveDeliveryMethods({ deliveryMethods: [] })).toEqual([]);
			expect(getEffectivePaymentMethods({ paymentMethods: [] })).toEqual([]);
			expect(getEnabledDeliveryMethods({ deliveryMethods: [] })).toEqual([]);
			expect(getEnabledPaymentMethods({ paymentMethods: [] })).toEqual([]);
		});
	});

	describe('payment confirmation invariants', () => {
		it('forces bank_transfer to manual even when automatic is requested', () => {
			expect(resolvePaymentConfirmationMode('bank_transfer', 'automatic')).toBe('manual');
			const [method] = sanitizePaymentMethods([
				{
					id: 'trf',
					type: 'bank_transfer',
					name: 'Transferencia',
					enabled: true,
					confirmationMode: 'automatic'
				}
			]);
			expect(method.confirmationMode).toBe('manual');
		});

		it('forces payment_link and mercadopago_checkout to automatic even when manual is requested', () => {
			expect(resolvePaymentConfirmationMode('payment_link', 'manual')).toBe('automatic');
			expect(resolvePaymentConfirmationMode('mercadopago_checkout', 'manual')).toBe('automatic');
			const methods = sanitizePaymentMethods([
				{
					id: 'link',
					type: 'payment_link',
					name: 'Link de pago',
					enabled: true,
					confirmationMode: 'manual'
				},
				{
					id: 'mp',
					type: 'mercadopago_checkout',
					name: 'Checkout Mercado Pago',
					enabled: true,
					confirmationMode: 'manual'
				}
			]);
			expect(methods[0].confirmationMode).toBe('automatic');
			expect(methods[1].confirmationMode).toBe('automatic');
		});

		it('forces cash to manual and allows custom to pick manual or automatic', () => {
			expect(resolvePaymentConfirmationMode('cash', 'automatic')).toBe('manual');
			expect(resolvePaymentConfirmationMode('custom')).toBe('manual');
			expect(resolvePaymentConfirmationMode('custom', 'automatic')).toBe('automatic');
			expect(resolvePaymentConfirmationMode('custom', 'manual')).toBe('manual');
		});
	});

	describe('sanitization', () => {
		it('deduplicates duplicate IDs and skips entries without name', () => {
			const deliveries = sanitizeDeliveryMethods([
				{ id: 'envio', type: 'delivery', name: 'Envío Norte', enabled: true },
				{ id: 'envio', type: 'delivery', name: 'Envío Sur', enabled: true },
				{ id: 'empty', type: 'pickup', name: '   ', enabled: true }
			]);
			expect(deliveries.map((m) => m.id)).toEqual(['envio', 'envio-2']);

			const payments = sanitizePaymentMethods([
				{ id: 'pago', type: 'cash', name: 'Efectivo local', enabled: true },
				{ id: 'pago', type: 'cash', name: 'Efectivo entrega', enabled: true },
				{ id: 'bad', type: 'cash', name: '', enabled: true }
			]);
			expect(payments.map((m) => m.id)).toEqual(['pago', 'pago-2']);
		});

		it('keeps bankDetails only for bank_transfer and drops blank fields', () => {
			const [transfer, cash] = sanitizePaymentMethods([
				{
					id: 'trf',
					type: 'bank_transfer',
					name: 'Transferencia Galicia',
					enabled: true,
					bankDetails: {
						alias: ' mi.alias.mp ',
						cbuCvu: '   ',
						accountHolder: 'Panadería Sur'
					}
				},
				{
					id: 'cash',
					type: 'cash',
					name: 'Efectivo',
					enabled: true,
					bankDetails: {
						alias: 'should.not.stay'
					}
				}
			]);
			expect(transfer.bankDetails).toEqual({
				alias: 'mi.alias.mp',
				accountHolder: 'Panadería Sur'
			});
			expect(cash.bankDetails).toBeUndefined();
		});

		it('keeps cost only when costMode is fixed and clamps negative costs to 0', () => {
			const methods = sanitizeDeliveryMethods([
				{
					id: 'free',
					type: 'pickup',
					name: 'Retiro',
					enabled: true,
					costMode: 'free',
					cost: 1200
				},
				{
					id: 'fixed',
					type: 'delivery',
					name: 'Moto',
					enabled: true,
					costMode: 'fixed',
					cost: 2500.456
				},
				{
					id: 'neg',
					type: 'delivery',
					name: 'Promo',
					enabled: true,
					costMode: 'fixed',
					cost: -100
				},
				{
					id: 'coord',
					type: 'shipping',
					name: 'Correo',
					enabled: true,
					costMode: 'to_coordinate',
					cost: 5000
				}
			]);
			expect(methods[0].cost).toBeUndefined();
			expect(methods[1].cost).toBe(2500.46);
			expect(methods[2].cost).toBe(0);
			expect(methods[3].cost).toBeUndefined();
		});
	});

	describe('formatting helpers', () => {
		it('formats delivery cost labels and bank summary', () => {
			expect(formatDeliveryCostLabel({ costMode: 'free' }, '$')).toBe('Gratis');
			expect(formatDeliveryCostLabel({ costMode: 'to_coordinate' }, '$')).toBe('A coordinar');
			expect(formatDeliveryCostLabel({ costMode: 'fixed', cost: 2500 }, '$')).toBe('$2.500');
			expect(
				formatBankDetailsSummary({
					alias: 'pasteleria.mp',
					cbuCvu: '0000003100000000000001',
					accountHolder: 'Ana Pérez',
					bankName: 'Mercado Pago'
				})
			).toBe(
				'Alias: pasteleria.mp · CBU/CVU: 0000003100000000000001 · Titular: Ana Pérez · Banco: Mercado Pago'
			);
		});

		it('formats only enabled methods for bot context', () => {
			const deliveryText = formatDeliveryMethodsForBot(
				[
					{
						id: 'pickup',
						type: 'pickup',
						name: 'Retiro en local',
						enabled: true,
						costMode: 'free',
						requiresAddress: false,
						locationOrZone: 'Av. Santa Fe 1234'
					},
					{
						id: 'shipping',
						type: 'shipping',
						name: 'Correo',
						enabled: false,
						costMode: 'to_coordinate',
						requiresAddress: true
					}
				],
				'$'
			);
			expect(deliveryText).toContain('Retiro en local (Gratis · Av. Santa Fe 1234)');
			expect(deliveryText).not.toContain('Correo');

			const paymentText = formatPaymentMethodsForBot([
				{
					id: 'trf',
					type: 'bank_transfer',
					name: 'Transferencia',
					enabled: true,
					confirmationMode: 'manual',
					bankDetails: { alias: 'tienda.mp' },
					instructions: 'Enviar comprobante'
				},
				{
					id: 'mp',
					type: 'mercadopago_checkout',
					name: 'Checkout Mercado Pago',
					enabled: true,
					confirmationMode: 'automatic'
				},
				{
					id: 'disabled',
					type: 'cash',
					name: 'Efectivo',
					enabled: false,
					confirmationMode: 'manual'
				}
			]);
			expect(paymentText).toContain(
				'Transferencia (comprobación manual · Alias: tienda.mp · Enviar comprobante)'
			);
			expect(paymentText).toContain('Checkout Mercado Pago (confirmación automática de pedido)');
			expect(paymentText).not.toContain('Efectivo');
		});
	});
});
