import type { AgentFlowState } from './agent-flow.entity';

export type FlowTemplateId = 'blank' | 'sales_orders' | 'services_quotes' | 'static_menu';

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
		id: 'blank',
		label: 'En blanco',
		badge: 'Mínimo',
		description: 'Arrancá con un solo estado inicial editable.',
		defaultName: 'Nuevo Flujo',
		defaultDescription: '',
		stateCount: 1
	},
	{
		id: 'sales_orders',
		label: 'Ventas con borrador y seña',
		badge: 'E-commerce',
		description: 'Toma pedido con IA, recibe comprobante, confirma manualmente y deriva a humano.',
		defaultName: 'Flujo de Ventas',
		defaultDescription: 'Atención de pedidos con borrador IA, revisión de comprobante y derivación.',
		stateCount: 4
	},
	{
		id: 'services_quotes',
		label: 'Servicios y presupuestos',
		badge: 'Leads',
		description: 'Califica la consulta, registra el evento, notifica al equipo y permite enviar presupuesto.',
		defaultName: 'Servicios y Presupuestos',
		defaultDescription: 'Calificación inicial de leads con presupuesto manual y derivación al equipo.',
		stateCount: 3
	},
	{
		id: 'static_menu',
		label: 'Menú rápido (0 tokens)',
		badge: 'Sin IA',
		description: 'Opciones fijas 1/2 con reglas exactas para horarios/info y pase a atención humana.',
		defaultName: 'Menú Rápido',
		defaultDescription: 'Respuestas fijas sin consumo de tokens con derivación al equipo.',
		stateCount: 3
	}
];

export interface BuildFlowTemplateResult {
	initialStateId: string;
	states: AgentFlowState[];
}

export function isFlowTemplateId(raw: string): raw is FlowTemplateId {
	return FLOW_TEMPLATES.some((t) => t.id === raw);
}

export function buildFlowFromTemplate(
	templateId: FlowTemplateId,
	options?: { topicId?: string }
): BuildFlowTemplateResult {
	const topicId = options?.topicId?.trim() || 'human_attention';

	if (templateId === 'sales_orders') {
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
							id: 'tr_comprobante',
							groupId: 'tr_comprobante',
							when: 'Cuando el cliente envía una imagen de comprobante de pago',
							targetType: 'state',
							targetId: 'verify_payment',
							mode: 'deterministic',
							matchType: 'media_image',
							patterns: [],
							position: { x: 20, y: 315 }
						},
						{
							id: 'tr_humano',
							groupId: 'tr_humano',
							when: 'Cuando el cliente pide hablar con una persona o tiene un reclamo',
							targetType: 'state',
							targetId: 'human_handoff',
							mode: 'ai',
							position: { x: 370, y: 315 }
						}
					],
					position: { x: 200, y: 120 }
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
							mode: 'manual',
							buttonLabel: 'Confirmar pedido',
							replyMessage:
								'¡Gracias {{nombreCliente}}! Confirmamos tu pedido #{{order_number}} por ${{order_total}}.',
							autoRespond: false,
							actions: [
								{ id: 'act_confirm_commit', type: 'commit_draft' },
								{ id: 'act_confirm_resume', type: 'resume_bot' }
							],
							position: { x: 20, y: 655 }
						}
					],
					position: { x: 20, y: 460 }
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
					position: { x: 20, y: 800 }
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
							mode: 'manual',
							buttonLabel: 'Devolver al bot',
							autoRespond: false,
							actions: [
								{ id: 'act_return_resume_sales', type: 'resume_bot' },
								{ id: 'act_return_reset_sales', type: 'reset_flow' }
							],
							position: { x: 640, y: 315 }
						}
					],
					position: { x: 370, y: 460 }
				}
			]
		};
	}

	if (templateId === 'services_quotes') {
		return {
			initialStateId: 'start',
			states: [
				{
					id: 'start',
					name: '1. Consulta inicial',
					mode: 'ai',
					objective:
						'Saludar al cliente, entender qué servicio necesita, fechas o alcance aproximado, y guardar sus datos con upsert_customer.',
					enabled: true,
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: ['get_business_info', 'upsert_customer'],
					allowImages: true,
					allowAudio: true,
					allowVideo: false,
					onEnter: [],
					transitions: [
						{
							id: 'tr_lead_ready',
							groupId: 'tr_lead_ready',
							when: 'Cuando el cliente ya explicó qué servicio necesita y dejó sus datos básicos',
							targetType: 'state',
							targetId: 'quote_review',
							mode: 'ai',
							position: { x: 120, y: 315 }
						}
					],
					position: { x: 120, y: 120 }
				},
				{
					id: 'quote_review',
					name: '2. Presupuesto y derivación',
					mode: 'static',
					objective: '',
					staticMessage:
						'¡Perfecto! Ya registramos tu consulta. Un asesor la está revisando para pasarte un presupuesto a medida.',
					enabled: true,
					endResetMode: 'manual',
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					onEnter: [
						{
							id: 'act_lead_event',
							type: 'log_event',
							title: 'Lead calificado',
							color: 'emerald'
						},
						{
							id: 'act_lead_notify',
							type: 'notify',
							topicId,
							messageTemplate: '{{nombreCliente}} dejó una consulta lista para presupuestar.'
						},
						{
							id: 'act_lead_pause',
							type: 'pause_bot',
							mode: 'end_of_day'
						}
					],
					transitions: [
						{
							id: 'tr_send_quote',
							groupId: 'tr_send_quote',
							when: 'Enviar presupuesto estimado manualmente',
							targetType: 'state',
							targetId: 'quote_sent',
							mode: 'manual',
							buttonLabel: 'Enviar presupuesto',
							replyMessage:
								'Hola {{nombreCliente}}, te pasamos el presupuesto estimado: {{presupuesto}}. ¿Querés avanzar?',
							autoRespond: false,
							inputFields: [
								{
									key: 'presupuesto',
									label: 'Monto estimado',
									placeholder: 'Ej. $45.000',
									required: true
								}
							],
							position: { x: 120, y: 655 }
						},
						{
							id: 'tr_return_bot_services',
							groupId: 'tr_return_bot_services',
							when: 'Devolver la conversación al bot',
							targetType: 'state',
							targetId: 'start',
							mode: 'manual',
							buttonLabel: 'Devolver al bot',
							autoRespond: false,
							actions: [
								{ id: 'act_resume_services', type: 'resume_bot' },
								{ id: 'act_reset_services', type: 'reset_flow' }
							],
							position: { x: 460, y: 315 }
						}
					],
					position: { x: 120, y: 460 }
				},
				{
					id: 'quote_sent',
					name: '3. Presupuesto enviado',
					mode: 'static',
					objective: '',
					staticMessage:
						'Quedamos atentos a tu respuesta para coordinar el próximo paso.',
					enabled: true,
					endResetMode: 'next_day',
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					onEnter: [
						{
							id: 'act_quote_sent_event',
							type: 'log_event',
							title: 'Presupuesto enviado',
							description: 'Monto: {{presupuesto}}',
							color: 'sky'
						}
					],
					transitions: [],
					position: { x: 120, y: 800 }
				}
			]
		};
	}

	if (templateId === 'static_menu') {
		return {
			initialStateId: 'start',
			states: [
				{
					id: 'start',
					name: '1. Menú principal',
					mode: 'static',
					objective: '',
					staticMessage:
						'¡Hola! Elegí una opción escribiendo el número:\n1. Información y horarios\n2. Hablar con el equipo',
					fallbackMessage: 'Por favor respondé 1 o 2 para que podamos ayudarte.',
					enabled: true,
					endResetMode: 'next_day',
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					onEnter: [],
					transitions: [
						{
							id: 'tr_opt_info',
							groupId: 'tr_opt_info',
							when: 'El cliente elige opción 1 (información y horarios)',
							targetType: 'state',
							targetId: 'info_hours',
							mode: 'deterministic',
							matchType: 'exact',
							patterns: ['1', 'horarios', 'info'],
							position: { x: 40, y: 315 }
						},
						{
							id: 'tr_opt_team',
							groupId: 'tr_opt_team',
							when: 'El cliente elige opción 2 (hablar con el equipo)',
							targetType: 'state',
							targetId: 'team_handoff',
							mode: 'deterministic',
							matchType: 'exact',
							patterns: ['2', 'humano', 'asesor'],
							position: { x: 380, y: 315 }
						}
					],
					position: { x: 210, y: 120 }
				},
				{
					id: 'info_hours',
					name: '2. Información y horarios',
					mode: 'static',
					objective: '',
					staticMessage:
						'Atendemos de lunes a viernes de 9:00 a 18:00. Escribí 0 para volver al menú principal.',
					fallbackMessage: 'Escribí 0 para volver al menú principal.',
					enabled: true,
					endResetMode: 'next_day',
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					onEnter: [],
					transitions: [
						{
							id: 'tr_back_menu',
							groupId: 'tr_back_menu',
							when: 'Volver al menú principal',
							targetType: 'state',
							targetId: 'start',
							mode: 'deterministic',
							matchType: 'exact',
							patterns: ['0', 'menu', 'volver'],
							position: { x: -160, y: 315 }
						}
					],
					position: { x: 40, y: 460 }
				},
				{
					id: 'team_handoff',
					name: '3. Hablar con el equipo',
					mode: 'static',
					objective: '',
					staticMessage:
						'Ya le avisamos al equipo para responderte por acá en breve.',
					enabled: true,
					endResetMode: 'manual',
					catalogMode: 'none',
					allowedProductIds: [],
					allowedTools: [],
					onEnter: [
						{
							id: 'act_menu_notify',
							type: 'notify',
							topicId,
							messageTemplate: '{{nombreCliente}} eligió hablar con el equipo desde el menú.'
						},
						{
							id: 'act_menu_pause',
							type: 'pause_bot',
							mode: 'end_of_day'
						}
					],
					transitions: [],
					position: { x: 380, y: 460 }
				}
			]
		};
	}

	// blank
	return {
		initialStateId: 'start',
		states: [
			{
				id: 'start',
				name: '1. Inicio',
				mode: 'ai',
				objective: 'Saludar al cliente y entender su consulta.',
				enabled: true,
				catalogMode: 'all',
				allowedProductIds: [],
				allowedTools: ['get_catalog', 'get_business_info'],
				transitions: [],
				position: { x: 80, y: 140 }
			}
		]
	};
}
