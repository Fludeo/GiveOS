import { describe, expect, it } from 'vitest';
import {
	FLOW_TEMPLATES,
	buildFlowFromTemplate,
	isFlowTemplateId,
	resolveSalesTemplateFlags
} from './agent-flow-templates';
import { validateFlowGraph } from './agent-flow-validation';

describe('agent-flow-templates', () => {
	it('only exposes the unified sales_orders template', () => {
		expect(FLOW_TEMPLATES.map((t) => t.id)).toEqual(['sales_orders']);
		expect(isFlowTemplateId('sales_orders')).toBe(true);
		expect(isFlowTemplateId('blank')).toBe(false);
		expect(isFlowTemplateId('services_quotes')).toBe(false);
		expect(isFlowTemplateId('static_menu')).toBe(false);
		expect(isFlowTemplateId('unknown_template')).toBe(false);
	});

	it('resolves optional branch flags from business commerce settings', () => {
		expect(resolveSalesTemplateFlags(undefined)).toEqual({
			enableShippingData: false,
			enablePaymentLink: false
		});

		expect(
			resolveSalesTemplateFlags({
				deliveryMethods: [
					{
						id: 'pickup',
						type: 'pickup',
						name: 'Retiro',
						enabled: true,
						costMode: 'free',
						requiresAddress: false
					}
				],
				paymentMethods: [
					{
						id: 'bank_transfer',
						type: 'bank_transfer',
						name: 'Transferencia',
						enabled: true,
						confirmationMode: 'manual'
					}
				]
			})
		).toEqual({
			enableShippingData: false,
			enablePaymentLink: false
		});

		expect(
			resolveSalesTemplateFlags({
				deliveryMethods: [
					{
						id: 'delivery',
						type: 'delivery',
						name: 'Envío a domicilio',
						enabled: true,
						costMode: 'to_coordinate',
						requiresAddress: true
					}
				],
				paymentMethods: [
					{
						id: 'mercadopago_checkout',
						type: 'mercadopago_checkout',
						name: 'Checkout Mercado Pago',
						enabled: true,
						confirmationMode: 'automatic'
					}
				]
			})
		).toEqual({
			enableShippingData: true,
			enablePaymentLink: true
		});

		expect(
			resolveSalesTemplateFlags({
				paymentMethods: [
					{
						id: 'payment_link',
						type: 'payment_link',
						name: 'Link de pago',
						enabled: true,
						confirmationMode: 'automatic'
					}
				]
			})
		).toEqual({
			enableShippingData: false,
			enablePaymentLink: true
		});
	});

	const combinations = [
		{ enableShippingData: false, enablePaymentLink: false },
		{ enableShippingData: true, enablePaymentLink: false },
		{ enableShippingData: false, enablePaymentLink: true },
		{ enableShippingData: true, enablePaymentLink: true }
	];

	for (const combo of combinations) {
		it(`builds full 6-state tree with 0 validation errors for shipping=${combo.enableShippingData}, paymentLink=${combo.enablePaymentLink}`, () => {
			const built = buildFlowFromTemplate('sales_orders', {
				topicId: 'human_attention',
				...combo
			});

			expect(built.states).toHaveLength(6);
			const byId = new Map(built.states.map((s) => [s.id, s]));
			expect(byId.get('start')?.enabled).toBe(true);
			expect(byId.get('verify_payment')?.enabled).toBe(true);
			expect(byId.get('order_confirmed')?.enabled).toBe(true);
			expect(byId.get('human_handoff')?.enabled).toBe(true);
			expect(byId.get('collect_shipping')?.enabled).toBe(combo.enableShippingData);
			expect(byId.get('payment_link')?.enabled).toBe(combo.enablePaymentLink);

			const startTr = new Map((byId.get('start')?.transitions ?? []).map((t) => [t.id, t]));
			expect(startTr.get('tr_shipping_data')?.enabled).toBe(combo.enableShippingData);
			expect(startTr.get('tr_payment_link')?.enabled).toBe(combo.enablePaymentLink);
			expect(startTr.get('tr_comprobante')?.enabled).toBe(true);
			expect(startTr.get('tr_humano')?.enabled).toBe(true);

			const shippingTr = new Map(
				(byId.get('collect_shipping')?.transitions ?? []).map((t) => [t.id, t])
			);
			expect(shippingTr.get('tr_shipping_to_comprobante')?.enabled).toBe(combo.enableShippingData);
			expect(shippingTr.get('tr_shipping_to_payment_link')?.enabled).toBe(
				combo.enableShippingData && combo.enablePaymentLink
			);

			const linkTr = new Map((byId.get('payment_link')?.transitions ?? []).map((t) => [t.id, t]));
			expect(linkTr.get('tr_payment_link_confirmed')?.enabled).toBe(combo.enablePaymentLink);

			const validation = validateFlowGraph(built.states, built.initialStateId, {
				activeProductIds: new Set<string>(),
				otherFlowIds: new Set<string>()
			});
			expect(validation.errors).toEqual([]);
		});
	}
});
