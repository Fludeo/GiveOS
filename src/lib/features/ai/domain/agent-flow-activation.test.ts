import { describe, expect, it } from 'vitest';
import {
	canToggleBlockActivation,
	canToggleStateActivation,
	toggleBlockWithCascade,
	toggleStateWithCascade,
	type ActivatableBlock,
	type ActivatableState
} from './agent-flow-activation';

describe('agent-flow-activation (smart cascading toggle & reachability)', () => {
	it('cascades disable down an exclusive branch and restores it in 1 click', () => {
		const states: ActivatableState[] = [
			{ id: 'A', enabled: true },
			{ id: 'B', enabled: true },
			{ id: 'C', enabled: true }
		];
		const blocks: ActivatableBlock[] = [
			{ id: 'T1', enabled: true, sourceStateIds: ['A'], targetType: 'state', targetId: 'B' },
			{ id: 'T2', enabled: true, sourceStateIds: ['B'], targetType: 'state', targetId: 'C' }
		];

		// Apagar T1 desactiva B, T2 y C en cascada
		const off = toggleBlockWithCascade('T1', states, blocks, 'A');
		expect(off.changed).toBe(true);
		expect(off.states.map((s) => [s.id, s.enabled])).toEqual([
			['A', true],
			['B', false],
			['C', false]
		]);
		expect(off.blocks.map((b) => [b.id, b.enabled])).toEqual([
			['T1', false],
			['T2', false]
		]);

		// No se puede activar C porque su padre B está apagado
		expect(canToggleStateActivation('C', off.states, off.blocks, 'A').allowed).toBe(false);
		expect(canToggleBlockActivation('T2', off.states, off.blocks, 'A').allowed).toBe(false);

		// Pero T1 (conectada a A activo) SÍ se puede volver a activar y restaura toda la rama
		expect(canToggleBlockActivation('T1', off.states, off.blocks, 'A').allowed).toBe(true);
		const on = toggleBlockWithCascade('T1', off.states, off.blocks, 'A');
		expect(on.states.map((s) => [s.id, s.enabled])).toEqual([
			['A', true],
			['B', true],
			['C', true]
		]);
		expect(on.blocks.map((b) => [b.id, b.enabled])).toEqual([
			['T1', true],
			['T2', true]
		]);
	});

	it('preserves shared downstream states that still have another active path', () => {
		// A -> B -> C  y  A -> D -> C
		const states: ActivatableState[] = [
			{ id: 'A', enabled: true },
			{ id: 'B', enabled: true },
			{ id: 'D', enabled: true },
			{ id: 'C', enabled: true }
		];
		const blocks: ActivatableBlock[] = [
			{ id: 'T_AB', enabled: true, sourceStateIds: ['A'], targetType: 'state', targetId: 'B' },
			{ id: 'T_BC', enabled: true, sourceStateIds: ['B'], targetType: 'state', targetId: 'C' },
			{ id: 'T_AD', enabled: true, sourceStateIds: ['A'], targetType: 'state', targetId: 'D' },
			{ id: 'T_DC', enabled: true, sourceStateIds: ['D'], targetType: 'state', targetId: 'C' }
		];

		// Apagar T_AB solo apaga B y T_BC; D y C siguen activos por A -> D -> C
		const res = toggleBlockWithCascade('T_AB', states, blocks, 'A');
		expect(res.states.map((s) => [s.id, s.enabled])).toEqual([
			['A', true],
			['B', false],
			['D', true],
			['C', true]
		]);
		expect(res.blocks.map((b) => [b.id, b.enabled])).toEqual([
			['T_AB', false],
			['T_BC', false],
			['T_AD', true],
			['T_DC', true]
		]);
	});

	it('blocks enabling disconnected states/transitions and prevents disabling initial state', () => {
		const states: ActivatableState[] = [
			{ id: 'A', enabled: true },
			{ id: 'X', enabled: false }
		];
		const blocks: ActivatableBlock[] = [
			{ id: 'T_LOOSE', enabled: false, sourceStateIds: ['A'], targetType: null, targetId: '' }
		];

		expect(canToggleStateActivation('A', states, blocks, 'A').allowed).toBe(false);
		expect(canToggleStateActivation('X', states, blocks, 'A').allowed).toBe(false);
		expect(canToggleBlockActivation('T_LOOSE', states, blocks, 'A').allowed).toBe(false);

		const attempt = toggleStateWithCascade('X', states, blocks, 'A');
		expect(attempt.changed).toBe(false);
	});
});
