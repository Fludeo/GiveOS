import type { AgentFlowState, AgentFlowTransition } from './agent-flow.entity';

export type FlowRecipeId =
	| 'payment_proof'
	| 'manual_draft_approval'
	| 'human_handoff'
	| 'static_menu_branch'
	| 'capture_event_and_notify';

export interface FlowRecipeMeta {
	id: FlowRecipeId;
	label: string;
	description: string;
}

export const FLOW_RECIPES: FlowRecipeMeta[] = [
	{
		id: 'payment_proof',
		label: 'Recibir comprobante de pago',
		description: 'Regla de imagen → avisa al equipo, pausa el bot y espera revisión.'
	},
	{
		id: 'manual_draft_approval',
		label: 'Aprobación manual de borrador',
		description: 'Botones Confirmar y Rechazar borrador con mensaje al cliente.'
	},
	{
		id: 'human_handoff',
		label: 'Derivar a atención humana',
		description: 'Notifica al equipo, pausa el bot y suma botón para devolver al inicio.'
	},
	{
		id: 'static_menu_branch',
		label: 'Menú rápido 1/2 (0 tokens)',
		description: 'Menú fijo con opciones 1 y 2 conectadas a dos respuestas deterministas.'
	},
	{
		id: 'capture_event_and_notify',
		label: 'Registrar evento y notificar',
		description: 'Guarda un evento personalizado en la línea de tiempo y avisa al equipo.'
	}
];

export type FlowRecipeBlock = Omit<
	AgentFlowTransition,
	'id' | 'targetType' | 'position' | 'enabled' | 'groupId'
> & {
	id: string;
	enabled: boolean;
	sourceStateIds: string[];
	targetType: 'state' | 'flow' | null;
	position: { x: number; y: number };
};

export interface BuildFlowRecipeParams {
	existingStateIds: string[];
	existingBlockIds?: string[];
	sourceStateId?: string | null;
	sourceEnabled?: boolean;
	returnTargetStateId?: string | null;
	topicId?: string;
	basePosition?: { x: number; y: number };
}

export interface BuildFlowRecipeResult {
	states: AgentFlowState[];
	blocks: FlowRecipeBlock[];
}

function makeUniqueId(base: string, used: Set<string>): string {
	let candidate = base;
	let suffix = 2;
	while (used.has(candidate)) {
		candidate = `${base}_${suffix}`;
		suffix++;
	}
	used.add(candidate);
	return candidate;
}

/**
 * Construye estados y bloques de transición prearmados ("recetas") de 1 clic para el editor visual.
 * Es 100% puro: deduplica IDs contra los existentes y calcula posiciones sin superposición.
 */
export function buildFlowRecipe(
	recipeId: FlowRecipeId,
	params: BuildFlowRecipeParams
): BuildFlowRecipeResult {
	const usedStateIds = new Set(params.existingStateIds);
	const usedBlockIds = new Set(params.existingBlockIds ?? []);
	const base = params.basePosition ?? { x: 80, y: 140 };
	const sourceIds = params.sourceStateId ? [params.sourceStateId] : [];
	const enabled = Boolean(params.sourceStateId && params.sourceEnabled === true);
	const topicId = params.topicId?.trim() || 'human_attention';

	const nextActionId = (tag: string) => `act_${recipeId}_${tag}_${usedStateIds.size}_${usedBlockIds.size}`;

	if (recipeId === 'payment_proof') {
		const verifyId = makeUniqueId('verificar_comprobante', usedStateIds);
		const blockId = makeUniqueId('tr_comprobante', usedBlockIds);

		const verifyState: AgentFlowState = {
			id: verifyId,
			name: 'Verificar comprobante',
			mode: 'static',
			objective: '',
			staticMessage:
				'¡Gracias! Recibimos tu comprobante. En breve un encargado verifica el pago y te confirma por acá.',
			enabled,
			endResetMode: 'manual',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			allowImages: true,
			allowAudio: true,
			allowVideo: false,
			onEnter: [
				{
					id: nextActionId('notify'),
					type: 'notify',
					topicId,
					messageTemplate: '{{nombreCliente}} envió un comprobante para revisar.'
				},
				{
					id: nextActionId('pause'),
					type: 'pause_bot',
					mode: 'end_of_day'
				}
			],
			transitions: [],
			position: { x: Math.round(base.x), y: Math.round(base.y + 320) }
		};

		const block: FlowRecipeBlock = {
			id: blockId,
			when: 'Cuando el cliente envía un comprobante (imagen)',
			enabled,
			mode: 'deterministic',
			matchType: 'media_image',
			patterns: [],
			sourceStateIds: sourceIds,
			targetType: 'state',
			targetId: verifyId,
			position: { x: Math.round(base.x + 25), y: Math.round(base.y + 185) }
		};

		return { states: [verifyState], blocks: [block] };
	}

	if (recipeId === 'manual_draft_approval') {
		const approvedId = makeUniqueId('pedido_confirmado', usedStateIds);
		const rejectedId = makeUniqueId('pedido_rechazado', usedStateIds);
		const approveBlockId = makeUniqueId('tr_confirmar_borrador', usedBlockIds);
		const rejectBlockId = makeUniqueId('tr_rechazar_borrador', usedBlockIds);

		const approvedState: AgentFlowState = {
			id: approvedId,
			name: 'Pedido confirmado',
			mode: 'static',
			objective: '',
			staticMessage:
				'Tu pedido quedó confirmado. Si necesitás sumar algo más, escribinos por acá.',
			enabled,
			endResetMode: 'next_day',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			onEnter: [],
			transitions: [],
			position: { x: Math.round(base.x - 160), y: Math.round(base.y + 340) }
		};

		const rejectedState: AgentFlowState = {
			id: rejectedId,
			name: 'Pedido rechazado',
			mode: 'static',
			objective: '',
			staticMessage:
				'No pudimos confirmar el pedido. Si querés, contanos qué necesitás modificar y lo armamos de nuevo.',
			enabled,
			endResetMode: 'next_day',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			onEnter: [],
			transitions: [],
			position: { x: Math.round(base.x + 180), y: Math.round(base.y + 340) }
		};

		const approveBlock: FlowRecipeBlock = {
			id: approveBlockId,
			when: 'Confirmar el borrador manualmente',
			enabled,
			mode: 'manual',
			buttonLabel: 'Confirmar borrador',
			replyMessage:
				'¡Gracias {{nombreCliente}}! Confirmamos tu pedido #{{order_number}} por ${{order_total}}.',
			autoRespond: false,
			actions: [
				{ id: nextActionId('commit'), type: 'commit_draft' },
				{ id: nextActionId('resume_ok'), type: 'resume_bot' }
			],
			sourceStateIds: sourceIds,
			targetType: 'state',
			targetId: approvedId,
			position: { x: Math.round(base.x - 140), y: Math.round(base.y + 185) }
		};

		const rejectBlock: FlowRecipeBlock = {
			id: rejectBlockId,
			when: 'Rechazar el borrador manualmente',
			enabled,
			mode: 'manual',
			buttonLabel: 'Rechazar borrador',
			replyMessage:
				'Hola {{nombreCliente}}, cancelamos el borrador actual. Escribinos si querés hacer otro pedido.',
			autoRespond: false,
			actions: [
				{ id: nextActionId('discard'), type: 'discard_draft' },
				{ id: nextActionId('resume_ko'), type: 'resume_bot' }
			],
			sourceStateIds: sourceIds,
			targetType: 'state',
			targetId: rejectedId,
			position: { x: Math.round(base.x + 200), y: Math.round(base.y + 185) }
		};

		return { states: [approvedState, rejectedState], blocks: [approveBlock, rejectBlock] };
	}

	if (recipeId === 'static_menu_branch') {
		const menuId = makeUniqueId('menu_rapido', usedStateIds);
		const opt1Id = makeUniqueId('opcion_1', usedStateIds);
		const opt2Id = makeUniqueId('opcion_2', usedStateIds);
		const enterMenuBlockId = makeUniqueId('tr_ir_menu', usedBlockIds);
		const opt1BlockId = makeUniqueId('tr_opcion_1', usedBlockIds);
		const opt2BlockId = makeUniqueId('tr_opcion_2', usedBlockIds);

		const menuState: AgentFlowState = {
			id: menuId,
			name: 'Menú rápido',
			mode: 'static',
			objective: '',
			staticMessage:
				'Elegí una opción respondiendo el número:\n1. Ver información y horarios\n2. Hablar con un asesor',
			fallbackMessage: 'Por favor respondé 1 o 2.',
			enabled,
			endResetMode: 'next_day',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			onEnter: [],
			transitions: [],
			position: { x: Math.round(base.x), y: Math.round(base.y + 320) }
		};

		const opt1State: AgentFlowState = {
			id: opt1Id,
			name: 'Opción 1: Info',
			mode: 'static',
			objective: '',
			staticMessage: 'Atendemos de lunes a viernes de 9:00 a 18:00.',
			enabled,
			endResetMode: 'next_day',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			onEnter: [],
			transitions: [],
			position: { x: Math.round(base.x - 160), y: Math.round(base.y + 640) }
		};

		const opt2State: AgentFlowState = {
			id: opt2Id,
			name: 'Opción 2: Asesor',
			mode: 'static',
			objective: '',
			staticMessage: 'Ya le avisamos a una persona del equipo. En breve te responden por acá.',
			enabled,
			endResetMode: 'manual',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			onEnter: [
				{
					id: nextActionId('menu_notify'),
					type: 'notify',
					topicId,
					messageTemplate: '{{nombreCliente}} eligió hablar con un asesor.'
				},
				{
					id: nextActionId('menu_pause'),
					type: 'pause_bot',
					mode: 'end_of_day'
				}
			],
			transitions: [],
			position: { x: Math.round(base.x + 180), y: Math.round(base.y + 640) }
		};

		const enterMenuBlock: FlowRecipeBlock = {
			id: enterMenuBlockId,
			when: 'Cuando el cliente saluda o pide ver opciones',
			enabled,
			mode: 'ai',
			sourceStateIds: sourceIds,
			targetType: 'state',
			targetId: menuId,
			position: { x: Math.round(base.x + 25), y: Math.round(base.y + 185) }
		};

		const opt1Block: FlowRecipeBlock = {
			id: opt1BlockId,
			when: 'El cliente responde 1',
			enabled,
			mode: 'deterministic',
			matchType: 'exact',
			patterns: ['1', 'info', 'horarios'],
			sourceStateIds: [menuId],
			targetType: 'state',
			targetId: opt1Id,
			position: { x: Math.round(base.x - 140), y: Math.round(base.y + 505) }
		};

		const opt2Block: FlowRecipeBlock = {
			id: opt2BlockId,
			when: 'El cliente responde 2',
			enabled,
			mode: 'deterministic',
			matchType: 'exact',
			patterns: ['2', 'asesor', 'humano'],
			sourceStateIds: [menuId],
			targetType: 'state',
			targetId: opt2Id,
			position: { x: Math.round(base.x + 200), y: Math.round(base.y + 505) }
		};

		return {
			states: [menuState, opt1State, opt2State],
			blocks: [enterMenuBlock, opt1Block, opt2Block]
		};
	}

	if (recipeId === 'capture_event_and_notify') {
		const eventStateId = makeUniqueId('evento_registrado', usedStateIds);
		const enterBlockId = makeUniqueId('tr_registrar_evento', usedBlockIds);

		const eventState: AgentFlowState = {
			id: eventStateId,
			name: 'Evento registrado',
			mode: 'static',
			objective: '',
			staticMessage: '¡Listo! Ya registramos tu aviso y notificamos al equipo.',
			enabled,
			endResetMode: 'next_day',
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			onEnter: [
				{
					id: nextActionId('log_evt'),
					type: 'log_event',
					title: 'Evento desde flujo',
					description: 'Último mensaje: {{mensaje}}',
					color: 'sky'
				},
				{
					id: nextActionId('evt_notify'),
					type: 'notify',
					topicId,
					messageTemplate: '{{nombreCliente}} activó un evento en el flujo.'
				}
			],
			transitions: [],
			position: { x: Math.round(base.x), y: Math.round(base.y + 320) }
		};

		const enterBlock: FlowRecipeBlock = {
			id: enterBlockId,
			when: 'Cuando se cumple la condición para registrar el evento y avisar al equipo',
			enabled,
			mode: 'ai',
			sourceStateIds: sourceIds,
			targetType: 'state',
			targetId: eventStateId,
			position: { x: Math.round(base.x + 25), y: Math.round(base.y + 185) }
		};

		return { states: [eventState], blocks: [enterBlock] };
	}

	// human_handoff
	const handoffId = makeUniqueId('atencion_humana', usedStateIds);
	const enterBlockId = makeUniqueId('tr_derivar_humano', usedBlockIds);
	const returnBlockId = makeUniqueId('tr_devolver_bot', usedBlockIds);
	const returnTargetId =
		params.returnTargetStateId && params.returnTargetStateId !== handoffId
			? params.returnTargetStateId
			: (params.sourceStateId ?? '');

	const handoffState: AgentFlowState = {
		id: handoffId,
		name: 'Atención humana',
		mode: 'static',
		objective: '',
		staticMessage:
			'Ya le avisamos a una persona del equipo para ayudarte con tu consulta. En breve te responden por acá.',
		enabled,
		endResetMode: 'manual',
		catalogMode: 'none',
		allowedProductIds: [],
		allowedTools: [],
		onEnter: [
			{
				id: nextActionId('handoff_notify'),
				type: 'notify',
				topicId,
				messageTemplate: '{{nombreCliente}} pidió hablar con una persona.'
			},
			{
				id: nextActionId('handoff_pause'),
				type: 'pause_bot',
				mode: 'end_of_day'
			}
		],
		transitions: [],
		position: { x: Math.round(base.x), y: Math.round(base.y + 320) }
	};

	const enterBlock: FlowRecipeBlock = {
		id: enterBlockId,
		when: 'Cuando el cliente pide hablar con una persona o tiene un reclamo',
		enabled,
		mode: 'ai',
		sourceStateIds: sourceIds,
		targetType: 'state',
		targetId: handoffId,
		position: { x: Math.round(base.x + 25), y: Math.round(base.y + 185) }
	};

	const returnBlock: FlowRecipeBlock = {
		id: returnBlockId,
		when: 'Devolver conversación al bot',
		enabled: Boolean(enabled && returnTargetId),
		mode: 'manual',
		buttonLabel: 'Devolver al bot',
		autoRespond: false,
		actions: [
			{ id: nextActionId('return_resume'), type: 'resume_bot' },
			{ id: nextActionId('return_reset'), type: 'reset_flow' }
		],
		sourceStateIds: [handoffId],
		targetType: returnTargetId ? 'state' : null,
		targetId: returnTargetId,
		position: { x: Math.round(base.x + 280), y: Math.round(base.y + 330) }
	};

	return { states: [handoffState], blocks: [enterBlock, returnBlock] };
}
