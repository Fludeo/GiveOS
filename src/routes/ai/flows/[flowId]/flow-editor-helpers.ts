import {
	serializeFlowStatesFunctionalSnapshot,
	type AgentFlowState
} from '#lib/features/ai/domain/agent-flow.entity';

export function buildFlowDraftSnapshot(params: {
	name: string;
	description: string;
	isDefault: boolean;
	isActive: boolean;
	initialStateId: string;
	states: AgentFlowState[];
}): string {
	return JSON.stringify(params);
}

export function hasFlowDraftDiffFromPublished(
	publishedStates: AgentFlowState[] | null | undefined,
	publishedInitialStateId: string | null | undefined,
	fallbackInitialStateId: string,
	draftInitialStateId: string,
	draftStates: AgentFlowState[]
): boolean {
	if (!publishedStates || publishedStates.length === 0) {
		return false;
	}
	if ((publishedInitialStateId || fallbackInitialStateId) !== draftInitialStateId) {
		return true;
	}
	return (
		serializeFlowStatesFunctionalSnapshot(draftStates) !==
		serializeFlowStatesFunctionalSnapshot(publishedStates)
	);
}

export function createNewFlowState(existingStates: AgentFlowState[]): AgentFlowState {
	const idx = existingStates.length + 1;
	const id = `state_${Date.now().toString(36)}`;
	const lastState = existingStates[existingStates.length - 1];
	const nextPos = lastState?.position
		? { x: lastState.position.x, y: lastState.position.y + 360 }
		: { x: 80, y: (idx - 1) * 360 + 40 };
	return {
		id,
		name: `${idx}. Nuevo Paso`,
		objective: 'Define el objetivo que debe cumplir el agente en este estado.',
		enabled: true,
		catalogMode: 'all',
		allowedProductIds: [],
		allowedTools: ['get_catalog', 'get_business_info'],
		transitions: [],
		position: nextPos
	};
}

export function removeFlowStateAndReferences(
	states: AgentFlowState[],
	stateId: string
): AgentFlowState[] {
	return states
		.filter((s) => s.id !== stateId)
		.map((s) => ({
			...s,
			transitions: s.transitions.filter(
				(t) => !(t.targetType === 'state' && t.targetId === stateId)
			)
		}));
}

export async function postAutoSaveFlow(params: {
	businessId: string;
	flowId: string;
	name: string;
	description: string;
	isDefault: boolean;
	isActive: boolean;
	initialStateId: string;
	states: AgentFlowState[];
}): Promise<boolean> {
	const formData = new FormData();
	formData.set('businessId', params.businessId);
	formData.set('flowId', params.flowId);
	formData.set('name', params.name);
	formData.set('description', params.description);
	formData.set('isDefault', params.isDefault ? 'true' : 'false');
	formData.set('isActive', params.isActive ? 'true' : 'false');
	formData.set('initialStateId', params.initialStateId);
	formData.set('statesJson', JSON.stringify(params.states));

	const res = await fetch('?/saveFlow', {
		method: 'POST',
		headers: { accept: 'application/json' },
		body: formData
	});
	if (!res.ok) return false;
	const payload = await res.json().catch(() => null);
	if (payload?.type === 'failure' || payload?.type === 'error') {
		return false;
	}
	return true;
}
