import { describe, expect, it } from 'vitest';
import {
	FLOW_TEMPLATES,
	buildFlowFromTemplate,
	describeSalesTemplateConfig,
	isFlowTemplateId,
	normalizeSalesTemplateConfig,
	resolveSalesTemplateConfig,
	type SalesCashConfirmationMode,
	type SalesDeliveryMode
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

	it('normalizes missing payment methods by falling back to enableTransferProof', () => {
		expect(
			normalizeSalesTemplateConfig({
				deliveryMode: 'pickup_only',
				enableTransferProof: false,
				enableCash: false,
				enablePaymentLink: false,
				enableHumanHandoff: false
			})
		).toEqual({
			deliveryMode: 'pickup_only',
			enableTransferProof: true,
			enableCash: false,
			cashConfirmationMode: 'automatic',
			enablePaymentLink: false,
			enableHumanHandoff: false
		});
	});

	it('resolves default sales config from business commerce settings', () => {
		expect(resolveSalesTemplateConfig(undefined)).toEqual({
			deliveryMode: 'pickup_only',
			enableTransferProof: true,
			enableCash: false,
			cashConfirmationMode: 'automatic',
			enablePaymentLink: false,
			enableHumanHandoff: true
		});

		expect(
			resolveSalesTemplateConfig({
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
						id: 'cash',
						type: 'cash',
						name: 'Efectivo',
						enabled: true,
						confirmationMode: 'manual'
					}
				]
			})
		).toEqual({
			deliveryMode: 'pickup_only',
			enableTransferProof: false,
			enableCash: true,
			cashConfirmationMode: 'automatic',
			enablePaymentLink: false,
			enableHumanHandoff: true
		});

		expect(
			resolveSalesTemplateConfig({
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
					},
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
			deliveryMode: 'delivery_only',
			enableTransferProof: true,
			enableCash: false,
			cashConfirmationMode: 'automatic',
			enablePaymentLink: true,
			enableHumanHandoff: true
		});

		expect(
			resolveSalesTemplateConfig({
				deliveryMethods: [
					{
						id: 'pickup',
						type: 'pickup',
						name: 'Retiro',
						enabled: true,
						costMode: 'free',
						requiresAddress: false
					},
					{
						id: 'delivery',
						type: 'delivery',
						name: 'Envío',
						enabled: true,
						costMode: 'fixed',
						cost: 1500,
						requiresAddress: true
					}
				],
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
			deliveryMode: 'both',
			enableTransferProof: false,
			enableCash: false,
			cashConfirmationMode: 'automatic',
			enablePaymentLink: true,
			enableHumanHandoff: true
		});
	});

	const deliveryModes: SalesDeliveryMode[] = ['pickup_only', 'delivery_only', 'both'];
	const paymentCombos: Array<{
		enableTransferProof: boolean;
		enableCash: boolean;
		cashConfirmationMode: SalesCashConfirmationMode;
		enablePaymentLink: boolean;
	}> = [
		{ enableTransferProof: true, enableCash: false, cashConfirmationMode: 'automatic', enablePaymentLink: false },
		{ enableTransferProof: false, enableCash: true, cashConfirmationMode: 'automatic', enablePaymentLink: false },
		{ enableTransferProof: false, enableCash: true, cashConfirmationMode: 'manual', enablePaymentLink: false },
		{ enableTransferProof: false, enableCash: false, cashConfirmationMode: 'automatic', enablePaymentLink: true },
		{ enableTransferProof: true, enableCash: true, cashConfirmationMode: 'automatic', enablePaymentLink: false },
		{ enableTransferProof: true, enableCash: true, cashConfirmationMode: 'manual', enablePaymentLink: false },
		{ enableTransferProof: true, enableCash: false, cashConfirmationMode: 'automatic', enablePaymentLink: true },
		{ enableTransferProof: false, enableCash: true, cashConfirmationMode: 'automatic', enablePaymentLink: true },
		{ enableTransferProof: false, enableCash: true, cashConfirmationMode: 'manual', enablePaymentLink: true },
		{ enableTransferProof: true, enableCash: true, cashConfirmationMode: 'manual', enablePaymentLink: true }
	];
	const handoffModes = [false, true];

	for (const deliveryMode of deliveryModes) {
		for (const pay of paymentCombos) {
			for (const enableHumanHandoff of handoffModes) {
				const cfg = { deliveryMode, ...pay, enableHumanHandoff };
				const label = `delivery=${deliveryMode} transfer=${pay.enableTransferProof} cash=${pay.enableCash}(${pay.cashConfirmationMode}) link=${pay.enablePaymentLink} human=${enableHumanHandoff}`;

				it(`generates only required states with 0 errors and 0 warnings (${label})`, () => {
					const built = buildFlowFromTemplate('sales_orders', {
						topicId: 'human_attention',
						...cfg
					});
					const described = describeSalesTemplateConfig(cfg);

					const expectedIds = ['start'];
					if (deliveryMode !== 'pickup_only') expectedIds.push('collect_shipping');
					if (pay.enableTransferProof) expectedIds.push('verify_payment');
					if (pay.enableCash && pay.cashConfirmationMode === 'manual') {
						expectedIds.push('confirm_cash');
					}
					if (pay.enablePaymentLink) expectedIds.push('payment_link');
					expectedIds.push('order_confirmed');
					if (enableHumanHandoff) expectedIds.push('human_handoff');

					expect(built.states.map((s) => s.id)).toEqual(expectedIds);
					expect(described.stateCount).toBe(expectedIds.length);
					expect(described.stepNames).toHaveLength(expectedIds.length);

					for (const st of built.states) {
						expect(st.enabled).toBe(true);
						expect(st.position).toBeDefined();
						expect(Number.isFinite(st.position?.x)).toBe(true);
						expect(Number.isFinite(st.position?.y)).toBe(true);
						for (const tr of st.transitions) {
							expect(tr.enabled).toBe(true);
							expect(tr.position).toBeDefined();
							expect(Number.isFinite(tr.position?.x)).toBe(true);
							expect(Number.isFinite(tr.position?.y)).toBe(true);
						}
					}

					const validation = validateFlowGraph(built.states, built.initialStateId, {
						activeProductIds: new Set<string>(),
						otherFlowIds: new Set<string>()
					});
					expect(validation.errors).toEqual([]);
					expect(validation.warnings).toEqual([]);
				});
			}
		}
	}
});
