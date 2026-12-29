import type { AgentFlowState } from './agent-flow.entity';
import {
	getEnabledDeliveryMethods,
	getEnabledPaymentMethods,
	type DeliveryMethod,
	type PaymentMethod
} from '#lib/features/businesses/domain/commerce-methods.entity';

export type FlowTemplateId = 'sales_orders';

export interface FlowTemplateMeta {
	id: FlowTemplateId;
	label: string;
	badge: string;
	description: string;
	defaultName: string;
	defaultDescription: string;
	stateCount: number;
}

export const FLOW_TEMPLATES: FlowTemplateMeta[] = [
	{
		id: 'sales_orders',
		label: 'Flujo de ventas',
		badge: 'Ventas',
		description:
			'Atención con IA, borrador de pedido, verificación manual de comprobante y ramas opcionales de envío y link de pago (se activan según tu configuración).',
		defaultName: 'Flujo de Ventas',
		defaultDescription:
			'Atención de pedidos con borrador IA, verificación de comprobante y derivación.',
		stateCount: 6
	}
];

export interface SalesTemplateFlags {
	enableShippingData: boolean;
	enablePaymentLink: boolean;
}

export function resolveSalesTemplateFlags(
	settings?: { deliveryMethods?: DeliveryMethod[]; paymentMethods?: PaymentMethod[] } | null
): SalesTemplateFlags {
	const enableShippingData = Array.isArray(settings?.deliveryMethods)
		? getEnabledDeliveryMethods(settings).some((m) => m.requiresAddress)
		: false;

	const enablePaymentLink = getEnabledPaymentMethods(settings).some(
		(m) => m.type === 'payment_link' || m.type === 'mercadopago_checkout'
	);

	return {
		enableShippingData,
		enablePaymentLink
	};
}

export interface BuildFlowTemplateResult {
	initialStateId: string;
	states: AgentFlowState[];
}

export function isFlowTemplateId(raw: string): raw is FlowTemplateId {
	return FLOW_TEMPLATES.some((t) => t.id === raw);
}

export function buildFlowFromTemplate(
	_templateId: FlowTemplateId,
	options?: {
		topicId?: string;
		enableShippingData?: boolean;
		enablePaymentLink?: boolean;
	}
): BuildFlowTemplateResult {
	const topicId = options?.topicId?.trim() || 'human_attention';
	const enableShippingData = Boolean(options?.enableShippingData);
	const enablePaymentLink = Boolean(options?.enablePaymentLink);

	return {
		initialStateId: 'start',
		states: [
			{
				id: 'start',
				name: '1. Atención y pedidos',
				mode: 'ai',
				objective:
					'Saludar al cliente, responder dudas sobre productos y precios, y armar el borrador de pedido con upsert_order_draft junto con los datos del cliente.',
				enabled: true,
				catalogMode: 'all',
				allowedProductIds: [],
				allowedTools: [
					'get_catalog',
					'get_business_info',
					'upsert_order_draft',
					'upsert_customer'
				],
				allowImages: true,
				allowAudio: true,
				allowVideo: false,
				onEnter: [],
				transitions: [
					{
						id: 'tr_shipping_data',
						groupId: 'tr_shipping_data',
						when: 'Cuando el cliente ya confirmó su pedido y necesita envío a domicilio',
						targetType: 'state',
						targetId: 'collect_shipping',
						enabled: enableShippingData,
						mode: 'ai',
						position: { x: -160, y: 270 }
					},
					{
						id: 'tr_comprobante',
						groupId: 'tr_comprobante',
						when: 'Cuando el cliente envía una imagen de comprobante de pago',
						targetType: 'state',
						targetId: 'verify_payment',
						enabled: true,
						mode: 'deterministic',
						matchType: 'media_image',
						patterns: [],
						position: { x: 180, y: 270 }
					},
					{
						id: 'tr_payment_link',
						groupId: 'tr_payment_link',
						when: 'Cuando el cliente pide pagar con link de pago o Checkout de Mercado Pago',
						targetType: 'state',
						targetId: 'payment_link',
						enabled: enablePaymentLink,
						mode: 'ai',
						position: { x: 520, y: 270 }
					},
					{
						id: 'tr_humano',
						groupId: 'tr_humano',
						when: 'Cuando el cliente pide hablar con una persona o tiene un reclamo',
						targetType: 'state',
						targetId: 'human_handoff',
						enabled: true,
						mode: 'ai',
						position: { x: 860, y: 270 }
					}
				],
				position: { x: 260, y: 80 }
			},
			{
				id: 'collect_shipping',
				name: '2a. Datos de envío',
				mode: 'ai',
				objective:
					'Pedir y confirmar la dirección completa de entrega del cliente (calle, altura, piso/depto, localidad y referencias) y guardarla usando upsert_customer y upsert_order_draft.',
				enabled: enableShippingData,
				catalogMode: 'none',
				allowedProductIds: [],
				allowedTools: ['get_business_info', 'upsert_order_draft', 'upsert_customer'],
				allowImages: true,
				allowAudio: true,
				allowVideo: false,
				onEnter: [],
				transitions: [
					{
						id: 'tr_shipping_to_comprobante',
						groupId: 'tr_shipping_to_comprobante',
						when: 'Cuando el cliente envía una imagen de comprobante de pago',
						targetType: 'state',
						targetId: 'verify_payment',
						enabled: enableShippingData,
						mode: 'deterministic',
						matchType: 'media_image',
						patterns: [],
						position: { x: -160, y: 635 }
					},
					{
						id: 'tr_shipping_to_payment_link',
						groupId: 'tr_shipping_to_payment_link',
						when: 'Cuando el cliente ya completó los datos de envío y va a pagar con link de pago',
						targetType: 'state',
						targetId: 'payment_link',
						enabled: enableShippingData && enablePaymentLink,
						mode: 'ai',
						position: { x: 40, y: 635 }
					}
				],
				position: { x: -160, y: 450 }
			},
			{
				id: 'verify_payment',
				name: '2. Verificar comprobante',
				mode: 'static',
				objective: '',
				staticMessage:
					'¡Gracias! Recibimos tu comprobante. En breve un encargado verifica el pago y te confirma por acá.',
				fallbackMessage:
					'Nuestro equipo ya recibió tu comprobante y lo está revisando. En breve te respondemos.',
				enabled: true,
				endResetMode: 'manual',
				catalogMode: 'none',
				allowedProductIds: [],
				allowedTools: [],
				allowImages: true,
				allowAudio: true,
				allowVideo: false,
				onEnter: [
					{
						id: 'act_verify_notify',
						type: 'notify',
						topicId,
						messageTemplate: '{{nombreCliente}} envió un comprobante para revisar.'
					},
					{
						id: 'act_verify_pause',
						type: 'pause_bot',
						mode: 'end_of_day'
					}
				],
				transitions: [
					{
						id: 'tr_confirm_order',
						groupId: 'tr_confirm_order',
						when: 'Confirmar el pedido manualmente luego de revisar el pago',
						targetType: 'state',
						targetId: 'order_confirmed',
						enabled: true,
						mode: 'manual',
						buttonLabel: 'Confirmar pedido',
						replyMessage:
							'¡Gracias {{nombreCliente}}! Confirmamos tu pedido #{{order_number}} por ${{order_total}}.',
						autoRespond: false,
						inputFields: [
							{
								key: 'sena',
								label: 'Seña o pago recibido',
								placeholder: 'Ej. 15000',
								required: false
							}
						],
						actions: [
							{ id: 'act_confirm_commit', type: 'commit_draft', paidAmountVar: 'sena' },
							{ id: 'act_confirm_resume', type: 'resume_bot' }
						],
						position: { x: 180, y: 660 }
					}
				],
				position: { x: 180, y: 450 }
			},
			{
				id: 'payment_link',
				name: '2b. Link de pago',
				mode: 'ai',
				objective:
					'Confirmar el resumen del pedido e indicar al cliente que complete el pago mediante el link de pago habilitado.',
				enabled: enablePaymentLink,
				catalogMode: 'none',
				allowedProductIds: [],
				allowedTools: ['get_business_info', 'upsert_order_draft'],
				allowImages: true,
				allowAudio: true,
				allowVideo: false,
				onEnter: [
					{
						id: 'act_link_event',
						type: 'log_event',
						title: 'Esperando pago por link',
						color: 'sky'
					}
				],
				transitions: [
					{
						id: 'tr_payment_link_confirmed',
						groupId: 'tr_payment_link_confirmed',
						when: 'Marcar el pedido como confirmado cuando el pago por link se acredita',
						targetType: 'state',
						targetId: 'order_confirmed',
						enabled: enablePaymentLink,
						mode: 'manual',
						buttonLabel: 'Pago acreditado',
						replyMessage:
							'¡Gracias {{nombreCliente}}! Recibimos tu pago y confirmamos tu pedido #{{order_number}} por ${{order_total}}.',
						autoRespond: false,
						actions: [
							{ id: 'act_link_commit', type: 'commit_draft' },
							{ id: 'act_link_resume', type: 'resume_bot' }
						],
						position: { x: 520, y: 660 }
					}
				],
				position: { x: 520, y: 450 }
			},
			{
				id: 'order_confirmed',
				name: '3. Pedido confirmado',
				mode: 'static',
				objective: '',
				staticMessage:
					'Tu pedido quedó confirmado. Si necesitás sumar algo más o tenés alguna consulta, escribinos por acá.',
				enabled: true,
				endResetMode: 'next_day',
				catalogMode: 'none',
				allowedProductIds: [],
				allowedTools: [],
				onEnter: [
					{
						id: 'act_confirmed_event',
						type: 'log_event',
						title: 'Pedido confirmado en flujo',
						color: 'emerald'
					}
				],
				transitions: [],
				position: { x: 350, y: 850 }
			},
			{
				id: 'human_handoff',
				name: '4. Atención humana',
				mode: 'static',
				objective: '',
				staticMessage:
					'Ya le avisamos a una persona del equipo para ayudarte con tu consulta. En breve te responden por acá.',
				enabled: true,
				endResetMode: 'manual',
				catalogMode: 'none',
				allowedProductIds: [],
				allowedTools: [],
				onEnter: [
					{
						id: 'act_handoff_notify',
						type: 'notify',
						topicId,
						messageTemplate: '{{nombreCliente}} pidió hablar con una persona.'
					},
					{
						id: 'act_handoff_pause',
						type: 'pause_bot',
						mode: 'end_of_day'
					}
				],
				transitions: [
					{
						id: 'tr_return_bot_sales',
						groupId: 'tr_return_bot_sales',
						when: 'Devolver la conversación al bot',
						targetType: 'state',
						targetId: 'start',
						enabled: true,
						mode: 'manual',
						buttonLabel: 'Devolver al bot',
						autoRespond: false,
						actions: [
							{ id: 'act_return_resume_sales', type: 'resume_bot' },
							{ id: 'act_return_reset_sales', type: 'reset_flow' }
						],
						position: { x: 1120, y: 270 }
					}
				],
				position: { x: 860, y: 450 }
			}
		]
	};
}
