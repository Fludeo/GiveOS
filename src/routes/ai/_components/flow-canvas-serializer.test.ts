import { describe, expect, it } from 'vitest';
import {
	hasUnpublishedFlowChanges,
	type AgentFlow,
	type AgentFlowState
} from '#lib/features/ai/domain/agent-flow.entity';
import {
	duplicateFlowState,
	hydrateBlocksFromStates,
	serializeBlocksToStates
} from './flow-canvas-serializer';
import { computeNextStepPositions, computeStatePositions } from './flow-canvas-layout';

describe('flow-canvas-serializer & layout', () => {
	const baseStates: AgentFlowState[] = [
		{
			id: 'start',
			name: '1. Inicio',
			mode: 'ai',
			objective: 'Atender',
			enabled: true,
			catalogMode: 'all',
			allowedProductIds: [],
			allowedTools: ['get_catalog'],
			position: { x: 80, y: 140 },
			transitions: [
				{
					id: 't_ai',
					groupId: 'blk_ai',
					when: 'Pide evento',
					targetType: 'state',
					targetId: 'end',
					mode: 'ai',
					actions: [
						{ id: 'a1', type: 'log_event', title: 'Interesado', color: 'emerald' }
					],
					position: { x: 95, y: 310 }
				},
				{
					id: 't_det',
					groupId: 'blk_det',
					when: 'Imagen',
					targetType: 'state',
					targetId: 'end',
					mode: 'deterministic',
					matchType: 'media_image',
					patterns: [],
					actions: [
						{ id: 'a2', type: 'notify', topicId: 'human_attention' }
					],
					position: { x: 350, y: 310 }
				},
				{
					id: 't_man',
					groupId: 'blk_man',
					when: 'Confirmar',
					targetType: 'state',
					targetId: 'end',
					mode: 'manual',
					buttonLabel: 'Confirmar',
					actions: [
						{ id: 'a3', type: 'commit_draft', orderStatus: 'pending' }
					],
					position: { x: 600, y: 310 }
				}
			]
		},
		{
			id: 'end',
			name: '2. Fin',
			mode: 'static',
			objective: '',
			staticMessage: 'Gracias',
			enabled: true,
			catalogMode: 'none',
			allowedProductIds: [],
			allowedTools: [],
			position: { x: 80, y: 500 },
			transitions: []
		}
	];

	it('preserves actions on ai, deterministic, and manual transitions during round-trip', () => {
		const blocks = hydrateBlocksFromStates(baseStates, 'start', 'TB');
		expect(blocks).toHaveLength(3);

		const roundTrip = serializeBlocksToStates(baseStates, blocks);
		const start = roundTrip.find((s) => s.id === 'start')!;
		expect(start.transitions).toHaveLength(3);
		expect(start.transitions.find((t) => t.groupId === 'blk_ai')?.actions?.[0].type).toBe('log_event');
		expect(start.transitions.find((t) => t.groupId === 'blk_det')?.actions?.[0].type).toBe('notify');
		expect(start.transitions.find((t) => t.groupId === 'blk_man')?.actions?.[0]).toEqual({
			id: 'a3',
			type: 'commit_draft',
			orderStatus: 'pending'
		});
	});

	it('duplicates a state cleanly with unique id, disabled flag, no transitions, and offset position', () => {
		const dup1 = duplicateFlowState(baseStates[0], baseStates);
		expect(dup1.id).toBe('start_copia');
		expect(dup1.name).toBe('1. Inicio (copia)');
		expect(dup1.enabled).toBe(false);
		expect(dup1.transitions).toEqual([]);
		expect(dup1.position).toEqual({ x: 140, y: 220 });

		const dup2 = duplicateFlowState(baseStates[0], [...baseStates, dup1]);
		expect(dup2.id).toBe('start_copia_2');
	});

	it('computes state positions for TB, LR, and COMPACT layouts and offsets next steps', () => {
		const tb = computeStatePositions(baseStates, 'start', 'TB');
		const lr = computeStatePositions(baseStates, 'start', 'LR');
		const compact = computeStatePositions(baseStates, 'start', 'COMPACT');

		expect(tb.get('end')!.y).toBeGreaterThan(tb.get('start')!.y);
		expect(lr.get('end')!.x).toBeGreaterThan(lr.get('start')!.x);
		expect(compact.get('end')!.x).toBeLessThan(lr.get('end')!.x);

		const step0 = computeNextStepPositions({ x: 100, y: 100 }, 'TB', 0);
		const step1 = computeNextStepPositions({ x: 100, y: 100 }, 'TB', 1);
		expect(step1.statePos.x).toBeGreaterThan(step0.statePos.x);
	});

	it('keeps hasUnpublishedFlowChanges false after moving states and transition blocks in the canvas', () => {
		const published = structuredClone(baseStates);
		const blocks = hydrateBlocksFromStates(baseStates, 'start', 'TB');

		const movedStates = structuredClone(baseStates).map((s) =>
			s.id === 'start' ? { ...s, position: { x: 420, y: 310 } } : s
		);
		const movedBlocks = blocks.map((b) =>
			b.id === 'blk_ai' ? { ...b, position: { x: 510, y: 460 } } : b
		);
		const serialized = serializeBlocksToStates(movedStates, movedBlocks);

		const flow: AgentFlow = {
			id: 'flow-1',
			businessId: 'biz-1',
			name: 'Flujo prueba',
			description: null,
			isDefault: true,
			isActive: true,
			initialStateId: 'start',
			states: serialized,
			publishedInitialStateId: 'start',
			publishedStates: published,
			publishedAt: new Date(),
			createdAt: new Date(),
			updatedAt: new Date()
		};

		expect(hasUnpublishedFlowChanges(flow)).toBe(false);
	});

	it('marks hasUnpublishedFlowChanges true when disconnecting a transition block in the canvas', () => {
		const published = structuredClone(baseStates);
		const blocks = hydrateBlocksFromStates(baseStates, 'start', 'TB');

		const disconnectedTarget = blocks.map((b) =>
			b.id === 'blk_ai' ? { ...b, targetId: '' } : b
		);
		const serializedNoTarget = serializeBlocksToStates(structuredClone(baseStates), disconnectedTarget);

		const flowNoTarget: AgentFlow = {
			id: 'flow-1',
			businessId: 'biz-1',
			name: 'Flujo prueba',
			description: null,
			isDefault: true,
			isActive: true,
			initialStateId: 'start',
			states: serializedNoTarget,
			publishedInitialStateId: 'start',
			publishedStates: published,
			publishedAt: new Date(),
			createdAt: new Date(),
			updatedAt: new Date()
		};
		expect(hasUnpublishedFlowChanges(flowNoTarget)).toBe(true);

		const disconnectedSource = blocks.map((b) =>
			b.id === 'blk_det' ? { ...b, sourceStateIds: [] } : b
		);
		const serializedNoSource = serializeBlocksToStates(structuredClone(baseStates), disconnectedSource);
		expect(
			hasUnpublishedFlowChanges({
				...flowNoTarget,
				states: serializedNoSource
			})
		).toBe(true);
	});

	it('round-trips requireConfirmation sparsely without triggering unpublished changes for default true', () => {
		const statesWithManual = structuredClone(baseStates);
		statesWithManual[0].transitions.push({
			id: 't_man_no_confirm',
			groupId: 'blk_man_no_confirm',
			when: 'Saltear modal',
			targetType: 'state',
			targetId: 'end',
			mode: 'manual',
			buttonLabel: 'Directo',
			requireConfirmation: false,
			position: { x: 800, y: 310 }
		});
		const published = structuredClone(statesWithManual);
		const blocks = hydrateBlocksFromStates(statesWithManual, 'start', 'TB');

		const defaultManualBlock = blocks.find((b) => b.id === 'blk_man')!;
		const disabledConfirmBlock = blocks.find((b) => b.id === 'blk_man_no_confirm')!;
		expect(defaultManualBlock.requireConfirmation).toBe(true);
		expect(disabledConfirmBlock.requireConfirmation).toBe(false);

		const roundTrip = serializeBlocksToStates(statesWithManual, blocks);
		const start = roundTrip.find((s) => s.id === 'start')!;
		const serializedDefault = start.transitions.find((t) => t.groupId === 'blk_man')!;
		const serializedDisabled = start.transitions.find((t) => t.groupId === 'blk_man_no_confirm')!;

		expect('requireConfirmation' in serializedDefault).toBe(false);
		expect(serializedDisabled.requireConfirmation).toBe(false);

		expect(
			hasUnpublishedFlowChanges({
				id: 'flow-1',
				businessId: 'biz-1',
				name: 'Flujo prueba',
				description: null,
				isDefault: true,
				isActive: true,
				initialStateId: 'start',
				states: roundTrip,
				publishedInitialStateId: 'start',
				publishedStates: published,
				publishedAt: new Date(),
				createdAt: new Date(),
				updatedAt: new Date()
			})
		).toBe(false);
	});
});
