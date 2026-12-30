import type { AgentFlowState, AgentFlowTransition } from './agent-flow.entity';
import {
	getEnabledDeliveryMethods,
	getEnabledPaymentMethods,
	type DeliveryMethod,
	type PaymentMethod
} from '#lib/features/businesses/domain/commerce-methods.entity';

export type FlowTemplateId = 'sales_orders';

export type SalesDeliveryMode = 'pickup_only' | 'delivery_only' | 'both';
export type SalesCashConfirmationMode = 'automatic' | 'manual';

export interface SalesFlowTemplateConfig {
	deliveryMode: SalesDeliveryMode;
	enableTransferProof: boolean;
	enableCash: boolean;
	cashConfirmationMode: SalesCashConfirmationMode;
	enablePaymentLink: boolean;
	enableHumanHandoff: boolean;
}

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
			'Elegí cómo trabajás (retiro, envío o ambos y tus formas de pago) y generamos solo los estados y transiciones necesarios.',
		defaultName: 'Flujo de Ventas',
		defaultDescription: 'Atención de pedidos con borrador IA y cierre según tu modalidad.',
		stateCount: 4
	}
];

export function normalizeSalesTemplateConfig(
	raw?: Partial<SalesFlowTemplateConfig> | null
): SalesFlowTemplateConfig {
	const deliveryMode: SalesDeliveryMode =
		raw?.deliveryMode === 'delivery_only' || raw?.deliveryMode === 'both'
			? raw.deliveryMode
			: 'pickup_only';

	const cashConfirmationMode: SalesCashConfirmationMode =
		raw?.cashConfirmationMode === 'manual' ? 'manual' : 'automatic';

	let enableTransferProof = Boolean(raw?.enableTransferProof);
	const enableCash = Boolean(raw?.enableCash);
	const enablePaymentLink = Boolean(raw?.enablePaymentLink);
	const enableHumanHandoff = raw?.enableHumanHandoff !== false;

	if (!enableTransferProof && !enableCash && !enablePaymentLink) {
		enableTransferProof = true;
	}

	return {
		deliveryMode,
		enableTransferProof,
		enableCash,
		cashConfirmationMode,
		enablePaymentLink,
		enableHumanHandoff
	};
}

export function resolveSalesTemplateConfig(
	settings?: { deliveryMethods?: DeliveryMethod[]; paymentMethods?: PaymentMethod[] } | null
): SalesFlowTemplateConfig {
	let deliveryMode: SalesDeliveryMode = 'pickup_only';
	if (Array.isArray(settings?.deliveryMethods)) {
		const enabledDelivery = getEnabledDeliveryMethods(settings);
		const hasAddress = enabledDelivery.some((m) => m.requiresAddress);
		const hasNoAddress = enabledDelivery.some((m) => !m.requiresAddress);
		if (hasAddress && hasNoAddress) {
			deliveryMode = 'both';
		} else if (hasAddress) {
			deliveryMode = 'delivery_only';
		} else {
			deliveryMode = 'pickup_only';
		}
	}

	let enableTransferProof = true;
	let enableCash = false;
	let enablePaymentLink = false;

	if (Array.isArray(settings?.paymentMethods)) {
		const enabledPayments = getEnabledPaymentMethods(settings);
		enableTransferProof = enabledPayments.some((m) => m.type === 'bank_transfer');
		enableCash = enabledPayments.some((m) => m.type === 'cash');
		enablePaymentLink = enabledPayments.some(
			(m) => m.type === 'payment_link' || m.type === 'mercadopago_checkout'
		);
		if (!enableTransferProof && !enableCash && !enablePaymentLink) {
			enableTransferProof = true;
		}
	}

	return normalizeSalesTemplateConfig({
		deliveryMode,
		enableTransferProof,
		enableCash,
		cashConfirmationMode: 'automatic',
		enablePaymentLink,
		enableHumanHandoff: true
	});
}

export interface BuildFlowTemplateResult {
	initialStateId: string;
	states: AgentFlowState[];
}

export interface DescribedSalesTemplate {
	config: SalesFlowTemplateConfig;
	stepNames: string[];
	stateCount: number;
	defaultName: string;
	defaultDescription: string;
}

export function isFlowTemplateId(raw: string): raw is FlowTemplateId {
	return FLOW_TEMPLATES.some((t) => t.id === raw);
}

function buildPaymentMethodSummary(config: SalesFlowTemplateConfig): string {
	const parts: string[] = [];
	if (config.enableTransferProof) parts.push('transferencia con comprobante');
	if (config.enableCash) {
		parts.push(
			config.cashConfirmationMode === 'manual'
				? 'efectivo (con confirmación manual)'
				: 'efectivo'
		);
	}
	if (config.enablePaymentLink) parts.push('link de pago / Mercado Pago');
	if (parts.length === 1) return parts[0];
	return `${parts.slice(0, -1).join(', ')} o ${parts[parts.length - 1]}`;
}

function buildStartObjective(config: SalesFlowTemplateConfig): string {
	const paymentSummary = buildPaymentMethodSummary(config);
	if (config.deliveryMode === 'pickup_only') {
		return `Saludar al cliente, responder dudas sobre productos y precios, y armar el borrador de pedido con upsert_order_draft junto con los datos del cliente. Trabajamos solo con retiro en local (takeaway): no pedir dirección de envío. Medios de pago habilitados: ${paymentSummary}.`;
	}
	if (config.deliveryMode === 'delivery_only') {
		return `Saludar al cliente, responder dudas sobre productos y precios, y armar el borrador de pedido con upsert_order_draft junto con los datos del cliente. Trabajamos solo con envío a domicilio (luego se pedirán los datos de envío). Medios de pago habilitados: ${paymentSummary}.`;
	}
	return `Saludar al cliente, responder dudas sobre productos y precios, consultar si retira por el local o prefiere envío a domicilio, y armar el borrador de pedido con upsert_order_draft junto con los datos del cliente. Medios de pago habilitados: ${paymentSummary}.`;
}

function buildShippingObjective(config: SalesFlowTemplateConfig): string {
	const paymentSummary = buildPaymentMethodSummary(config);
	return `Pedir y confirmar la dirección completa de entrega del cliente (calle, altura, piso/depto, localidad y referencias) y guardarla usando upsert_customer y upsert_order_draft. Luego coordinar el pago según las opciones habilitadas: ${paymentSummary}.`;
}

function buildPaymentTransitions(
	prefix: string,
	topicId: string,
	config: SalesFlowTemplateConfig
): AgentFlowTransition[] {
	const transitions: AgentFlowTransition[] = [];

	if (config.enableTransferProof) {
		transitions.push({
			id: `${prefix}comprobante`,
			groupId: `${prefix}comprobante`,
			when: 'Cuando el cliente envía una imagen de comprobante de pago',
			targetType: 'state',
			targetId: 'verify_payment',
			enabled: true,
			mode: 'deterministic',
			matchType: 'media_image',
			patterns: []
		});
	}

	if (config.enableCash) {
		if (config.cashConfirmationMode === 'automatic') {
			transitions.push({
				id: `${prefix}cash_order`,
				groupId: `${prefix}cash_order`,
				when: 'Cuando el cliente ya confirmó todos los detalles del pedido y elige pagar en efectivo',
				targetType: 'state',
				targetId: 'order_confirmed',
				enabled: true,
				mode: 'ai',
				actions: [
					{ id: `act_${prefix}cash_commit`, type: 'commit_draft', orderStatus: 'pending' },
					{
						id: `act_${prefix}cash_notify`,
						type: 'notify',
						topicId,
						messageTemplate:
							'{{nombreCliente}} confirmó un pedido en efectivo (#{{order_number}} por ${{order_total}}).'
					}
				]
			});
		} else {
			transitions.push({
				id: `${prefix}cash_order`,
				groupId: `${prefix}cash_order`,
				when: 'Cuando el cliente ya confirmó su pedido y elige pagar en efectivo',
				targetType: 'state',
				targetId: 'confirm_cash',
				enabled: true,
				mode: 'ai'
			});
		}
	}

	if (config.enablePaymentLink) {
		transitions.push({
			id: `${prefix}payment_link`,
			groupId: `${prefix}payment_link`,
			when: 'Cuando el cliente pide pagar con link de pago o Checkout de Mercado Pago',
			targetType: 'state',
			targetId: 'payment_link',
			enabled: true,
			mode: 'ai'
		});
	}

	return transitions;
}

function applyTemplateLayout(
	states: AgentFlowState[],
	initialStateId: string
): AgentFlowState[] {
	if (states.length === 0) return states;

	const stateById = new Map(states.map((s) => [s.id, s]));
	const depthMap = new Map<string, number>();
	const startId = stateById.has(initialStateId) ? initialStateId : states[0].id;
	depthMap.set(startId, 0);

	const queue: string[] = [startId];
	while (queue.length > 0) {
		const currentId = queue.shift()!;
		const currentDepth = depthMap.get(currentId) ?? 0;
		const currentState = stateById.get(currentId);
		if (!currentState) continue;

		for (const tr of currentState.transitions) {
			if (tr.targetType === 'state' && stateById.has(tr.targetId) && !depthMap.has(tr.targetId)) {
				depthMap.set(tr.targetId, currentDepth + 1);
				queue.push(tr.targetId);
			}
		}
	}

	let maxDepth = 0;
	for (const d of depthMap.values()) {
		if (d > maxDepth) maxDepth = d;
	}
	for (const st of states) {
		if (!depthMap.has(st.id)) {
			maxDepth += 1;
			depthMap.set(st.id, maxDepth);
		}
	}

	const byDepth = new Map<number, AgentFlowState[]>();
	for (const st of states) {
		const d = depthMap.get(st.id) ?? 0;
		const bucket = byDepth.get(d) ?? [];
		bucket.push(st);
		byDepth.set(d, bucket);
	}

	const spacingX = 330;
	const rowHeight = 360;
	const centerX = 320;
	const startY = 80;
	const statePos = new Map<string, { x: number; y: number }>();

	for (const [depth, bucket] of byDepth.entries()) {
		const ordered = [...bucket].sort((a, b) => {
			if (a.id === 'human_handoff') return 1;
			if (b.id === 'human_handoff') return -1;
			return 0;
		});
		const totalWidth = (ordered.length - 1) * spacingX;
		const rowStartX = Math.round(centerX - totalWidth / 2);
		ordered.forEach((st, idx) => {
			statePos.set(st.id, {
				x: rowStartX + idx * spacingX,
				y: startY + depth * rowHeight
			});
		});
	}

	return states.map((st) => {
		const srcPos = statePos.get(st.id) ?? { x: centerX, y: startY };
		const transitions = st.transitions.map((tr, trIdx) => {
			const targetPos =
				tr.targetType === 'state' ? statePos.get(tr.targetId) : undefined;
			if (!targetPos) {
				return {
					...tr,
					position: {
						x: srcPos.x + trIdx * 240,
						y: srcPos.y + 180
					}
				};
			}
			if (targetPos.y <= srcPos.y) {
				return {
					...tr,
					position: {
						x: srcPos.x + 280,
						y: Math.round((srcPos.y + targetPos.y) / 2)
					}
				};
			}
			const ySpan = targetPos.y - srcPos.y;
			const midY =
				ySpan > rowHeight
					? srcPos.y + Math.round(ySpan * 0.55)
					: Math.round((srcPos.y + targetPos.y) / 2);
			return {
				...tr,
				position: {
					x: Math.round((srcPos.x + targetPos.x) / 2),
					y: midY
				}
			};
		});

		return {
			...st,
			position: srcPos,
			transitions
		};
	});
}

export function buildFlowFromTemplate(
	_templateId: FlowTemplateId,
	options?: { topicId?: string } & Partial<SalesFlowTemplateConfig>
): BuildFlowTemplateResult {
	const topicId = options?.topicId?.trim() || 'human_attention';
	const config = normalizeSalesTemplateConfig(options);

	const startTransitions: AgentFlowTransition[] = [];

	if (config.deliveryMode === 'delivery_only') {
		startTransitions.push({
			id: 'tr_shipping_data',
			groupId: 'tr_shipping_data',
			when: 'Cuando el cliente ya confirmó su pedido para envío a domicilio',
			targetType: 'state',
			targetId: 'collect_shipping',
			enabled: true,
			mode: 'ai'
		});
	} else if (config.deliveryMode === 'both') {
		startTransitions.push({
			id: 'tr_shipping_data',
			groupId: 'tr_shipping_data',
			when: 'Cuando el cliente ya confirmó su pedido y necesita envío a domicilio',
			targetType: 'state',
			targetId: 'collect_shipping',
			enabled: true,
			mode: 'ai'
		});
		startTransitions.push(...buildPaymentTransitions('tr_', topicId, config));
	} else {
		startTransitions.push(...buildPaymentTransitions('tr_', topicId, config));
	}

	if (config.enableHumanHandoff) {
		startTransitions.push({
			id: 'tr_humano',
			groupId: 'tr_humano',
			when: 'Cuando el cliente pide hablar con una persona o tiene un reclamo',
			targetType: 'state',
			targetId: 'human_handoff',
			enabled: true,
			mode: 'ai'
		});
	}

	const states: AgentFlowState[] = [
		{
			id: 'start',
			name: 'Atención y pedidos',
			mode: 'ai',
			objective: buildStartObjective(config),
			enabled: true,
			catalogMode: 'all',
			allowedProductIds: [],
			allowedTools: ['get_catalog', 'get_business_info', 'upsert_order_draft', 'upsert_customer'],
			allowImages: config.enableTransferProof,
			allowAudio: true,
			allowVideo: false,
			onEnter: [],
			transitions: startTransitions
		}
	];

	if (config.deliveryMode !== 'pickup_only') {
		states.push({
			id: 'collect_shipping',
			name: 'Datos de envío',
			mode: 'ai',
			objective: buildShippingObjective(config),
			enabled: true,
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: ['get_business_info', 'upsert_order_draft', 'upsert_customer'],
			allowImages: config.enableTransferProof,
			allowAudio: true,
			allowVideo: false,
			onEnter: [],
			transitions: buildPaymentTransitions('tr_shipping_', topicId, config)
		});
	}

	if (config.enableTransferProof) {
		states.push({
			id: 'verify_payment',
			name: 'Verificar comprobante',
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
					]
				}
			]
		});
	}

	if (config.enableCash && config.cashConfirmationMode === 'manual') {
		states.push({
			id: 'confirm_cash',
			name: 'Confirmar pedido (efectivo)',
			mode: 'static',
			objective: '',
			staticMessage:
				'¡Gracias! Recibimos tu pedido para pagar en efectivo. En breve un encargado lo revisa y te confirma por acá.',
			fallbackMessage:
				'Nuestro equipo ya recibió tu pedido en efectivo y lo está revisando. En breve te confirmamos.',
			enabled: true,
			endResetMode: 'manual',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			allowImages: false,
			allowAudio: true,
			allowVideo: false,
			onEnter: [
				{
					id: 'act_cash_manual_notify',
					type: 'notify',
					topicId,
					messageTemplate: '{{nombreCliente}} solicitó un pedido en efectivo para confirmar.'
				},
				{
					id: 'act_cash_manual_pause',
					type: 'pause_bot',
					mode: 'end_of_day'
				}
			],
			transitions: [
				{
					id: 'tr_confirm_cash_order',
					groupId: 'tr_confirm_cash_order',
					when: 'Confirmar manualmente el pedido con pago en efectivo',
					targetType: 'state',
					targetId: 'order_confirmed',
					enabled: true,
					mode: 'manual',
					buttonLabel: 'Confirmar pedido',
					replyMessage:
						'¡Gracias {{nombreCliente}}! Confirmamos tu pedido #{{order_number}} por ${{order_total}} (pago en efectivo).',
					autoRespond: false,
					actions: [
						{ id: 'act_cash_manual_commit', type: 'commit_draft', orderStatus: 'pending' },
						{ id: 'act_cash_manual_resume', type: 'resume_bot' }
					]
				}
			]
		});
	}

	if (config.enablePaymentLink) {
		states.push({
			id: 'payment_link',
			name: 'Link de pago',
			mode: 'ai',
			objective:
				'Confirmar el resumen del pedido e indicar al cliente que complete el pago mediante el link de pago habilitado.',
			enabled: true,
			endResetMode: 'manual',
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
					enabled: true,
					mode: 'manual',
					buttonLabel: 'Pago acreditado',
					replyMessage:
						'¡Gracias {{nombreCliente}}! Recibimos tu pago y confirmamos tu pedido #{{order_number}} por ${{order_total}}.',
					autoRespond: false,
					actions: [
						{ id: 'act_link_commit', type: 'commit_draft' },
						{ id: 'act_link_resume', type: 'resume_bot' }
					]
				}
			]
		});
	}

	states.push({
		id: 'order_confirmed',
		name: 'Pedido confirmado',
		mode: 'static',
		objective: '',
		staticMessage:
			'¡Listo! Tu pedido #{{order_number}} por ${{order_total}} quedó confirmado. Si necesitás sumar algo más o tenés alguna consulta, escribinos por acá.',
		fallbackMessage:
			'Tu pedido ya quedó confirmado. Si necesitás sumar algo más o tenés alguna consulta, escribinos por acá.',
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
		transitions: []
	});

	if (config.enableHumanHandoff) {
		states.push({
			id: 'human_handoff',
			name: 'Atención humana',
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
					]
				}
			]
		});
	}

	return {
		initialStateId: 'start',
		states: applyTemplateLayout(states, 'start')
	};
}

export function describeSalesTemplateConfig(
	raw?: Partial<SalesFlowTemplateConfig> | null
): DescribedSalesTemplate {
	const config = normalizeSalesTemplateConfig(raw);
	const built = buildFlowFromTemplate('sales_orders', config);
	const stepNames = built.states.map((s) => s.name);

	const deliveryLabel =
		config.deliveryMode === 'pickup_only'
			? 'Retiro'
			: config.deliveryMode === 'delivery_only'
				? 'Envíos'
				: 'Retiro y envíos';

	const paymentSummary = buildPaymentMethodSummary(config);

	return {
		config,
		stepNames,
		stateCount: built.states.length,
		defaultName: `Ventas (${deliveryLabel})`,
		defaultDescription: `Pedidos con ${deliveryLabel.toLowerCase()} y pago por ${paymentSummary}.`
	};
}
