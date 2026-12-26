import { describe, expect, it } from 'vitest';
import type { AgentFlowState, AgentFlowTransition } from './agent-flow.entity';
import { FLOW_RECIPES, buildFlowRecipe } from './agent-flow-recipes';
import { normalizeStates, validateFlowGraph } from './agent-flow-validation';

function applyRecipeToStates(
	baseStates: AgentFlowState[],
	recipeId: (typeof FLOW_RECIPES)[number]['id'],
	sourceStateId: string,
	returnTargetStateId?: string
): AgentFlowState[] {
	const built = buildFlowRecipe(recipeId, {
		existingStateIds: baseStates.map((s) => s.id),
		sourceStateId,
		sourceEnabled: true,
		returnTargetStateId: returnTargetStateId ?? sourceStateId,
		topicId: 'human_attention',
		basePosition: { x: 80, y: 140 }
	});

	const next = [...baseStates.map((s) => ({ ...s, transitions: [...s.transitions] })), ...built.states];
	for (const block of built.blocks) {
		for (const srcId of block.sourceStateIds) {
			const src = next.find((s) => s.id === srcId);
			if (!src || !block.targetType || !block.targetId) continue;
			const tr: AgentFlowTransition = {
				id: `${block.id}_${srcId}`,
				when: block.when,
				targetType: block.targetType,
				targetId: block.targetId,
				...(block.enabled ? {} : { enabled: false }),
				...(block.mode ? { mode: block.mode } : {}),
				...(block.matchType ? { matchType: block.matchType } : {}),
				...(block.patterns ? { patterns: block.patterns } : {}),
				...(block.buttonLabel ? { buttonLabel: block.buttonLabel } : {}),
				...(block.replyMessage ? { replyMessage: block.replyMessage } : {}),
				...(block.autoRespond === false ? { autoRespond: false } : {}),
				...(block.actions ? { actions: block.actions } : {})
			};
			src.transitions.push(tr);
		}
	}
	return normalizeStates(next);
}

describe('agent-flow-recipes', () => {
	const baseCtx = {
		activeProductIds: new Set<string>(),
		otherFlowIds: new Set<string>()
	};

	const baseRoot: AgentFlowState = {
		id: 'inicio',
		name: 'Inicio',
		mode: 'ai',
		objective: 'Atender al cliente',
		enabled: true,
		catalogMode: 'all',
		allowedProductIds: [],
		allowedTools: ['upsert_order_draft'],
		transitions: []
	};

	for (const recipe of FLOW_RECIPES) {
		it(`genera un grafo válido sin errores para "${recipe.id}" y deduplica IDs al insertar dos veces`, () => {
			const once = applyRecipeToStates([baseRoot], recipe.id, 'inicio', 'inicio');
			const onceValidation = validateFlowGraph(once, 'inicio', baseCtx);
			expect(onceValidation.errors).toEqual([]);

			const twice = applyRecipeToStates(once, recipe.id, 'inicio', 'inicio');
			const ids = twice.map((s) => s.id);
			expect(new Set(ids).size).toBe(ids.length);

			const twiceValidation = validateFlowGraph(twice, 'inicio', baseCtx);
			expect(twiceValidation.errors).toEqual([]);
		});
	}
});
