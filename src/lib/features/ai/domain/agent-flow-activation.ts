/**
 * Motor puro de activación / desactivación en cascada para grafos de flujos conversacionales.
 *
 * Reglas:
 * 1. Apagar una transición o estado recalcula por BFS qué nodos siguen siendo alcanzables
 *    desde `initialStateId`. Todo lo que queda sin camino activo se desactiva en cascada
 *    (sin tocar nodos que conservan otro camino activo).
 * 2. Nunca se puede activar un estado o transición desconectado de un camino activo.
 * 3. Al reactivar una transición o estado conectado a un padre activo, se reactiva
 *    automáticamente su subárbol conectado (1 clic apaga la rama, 1 clic la restaura).
 */

export interface ActivatableState {
	id: string;
	enabled: boolean;
}

export interface ActivatableBlock {
	id: string;
	enabled: boolean;
	sourceStateIds: string[];
	targetType: 'state' | 'flow' | null;
	targetId: string;
}

export function hasValidBlockTarget(
	block: ActivatableBlock,
	stateIdSet: Set<string>
): boolean {
	if (!block.targetType || !block.targetId) return false;
	if (block.targetType === 'state') return stateIdSet.has(block.targetId);
	return true;
}

/**
 * Calcula por BFS todos los estados habilitados alcanzables desde `initialStateId`
 * siguiendo únicamente bloques de transición habilitados.
 */
export function computeReachableEnabledStateIds(
	states: readonly ActivatableState[],
	blocks: readonly ActivatableBlock[],
	initialStateId: string
): Set<string> {
	const byId = new Map(states.map((s) => [s.id, s]));
	const reachable = new Set<string>();
	const init = byId.get(initialStateId);
	if (!init || !init.enabled) return reachable;

	reachable.add(init.id);
	const queue = [init.id];

	while (queue.length > 0) {
		const curId = queue.shift()!;
		for (const b of blocks) {
			if (!b.enabled) continue;
			if (!b.sourceStateIds.includes(curId)) continue;
			if (b.targetType !== 'state' || !b.targetId) continue;
			const target = byId.get(b.targetId);
			if (target && target.enabled && !reachable.has(target.id)) {
				reachable.add(target.id);
				queue.push(target.id);
			}
		}
	}

	return reachable;
}

/**
 * Indica si un estado puede encenderse/apagarse desde la UI:
 * - El estado inicial siempre permanece activo (no se apaga).
 * - Un estado ya activo (no inicial) siempre se puede apagar.
 * - Un estado inactivo solo se puede activar si existe al menos una transición conectada
 *   que llegue a él desde un estado activo alcanzable.
 */
export function canToggleStateActivation(
	stateId: string,
	states: readonly ActivatableState[],
	blocks: readonly ActivatableBlock[],
	initialStateId: string
): { allowed: boolean; reason?: string } {
	const st = states.find((s) => s.id === stateId);
	if (!st) return { allowed: false, reason: 'Estado no encontrado.' };

	if (stateId === initialStateId) {
		if (st.enabled) {
			return {
				allowed: false,
				reason: 'El estado inicial debe permanecer activo.'
			};
		}
		return { allowed: true };
	}

	if (st.enabled) {
		return { allowed: true };
	}

	const reachable = computeReachableEnabledStateIds(states, blocks, initialStateId);
	const hasActiveParentConnection = blocks.some(
		(b) =>
			b.targetType === 'state' &&
			b.targetId === stateId &&
			b.sourceStateIds.some((srcId) => reachable.has(srcId))
	);

	if (!hasActiveParentConnection) {
		return {
			allowed: false,
			reason: 'Conecta este estado desde un estado activo para poder activarlo.'
		};
	}

	return { allowed: true };
}

/**
 * Indica si un bloque de transición puede encenderse/apagarse desde la UI:
 * - Si ya está activo, siempre se puede apagar.
 * - Si está inactivo, solo se puede activar si tiene al menos un estado origen activo
 *   alcanzable y un destino conectado válido.
 */
export function canToggleBlockActivation(
	blockId: string,
	states: readonly ActivatableState[],
	blocks: readonly ActivatableBlock[],
	initialStateId: string
): { allowed: boolean; reason?: string } {
	const block = blocks.find((b) => b.id === blockId);
	if (!block) return { allowed: false, reason: 'Transición no encontrada.' };

	if (block.enabled) {
		return { allowed: true };
	}

	const stateIdSet = new Set(states.map((s) => s.id));
	if (!hasValidBlockTarget(block, stateIdSet)) {
		return {
			allowed: false,
			reason: 'Conecta un destino a esta transición para poder activarla.'
		};
	}

	const reachable = computeReachableEnabledStateIds(states, blocks, initialStateId);
	const hasActiveSource = block.sourceStateIds.some((srcId) => reachable.has(srcId));
	if (!hasActiveSource) {
		return {
			allowed: false,
			reason: 'Conecta esta transición desde un estado activo para poder activarla.'
		};
	}

	return { allowed: true };
}

/**
 * Propaga en cascada el apagado: desactiva cualquier estado no alcanzable desde `initialStateId`
 * y cualquier bloque sin origen alcanzable o cuyo estado destino quedó deshabilitado.
 */
export function cascadeDisableUnreachable<
	S extends ActivatableState,
	B extends ActivatableBlock
>(
	states: S[],
	blocks: B[],
	initialStateId: string
): { states: S[]; blocks: B[] } {
	const nextStates = states.map((s) => ({ ...s }));
	const nextBlocks = blocks.map((b) => ({ ...b }));
	const stateIdSet = new Set(nextStates.map((s) => s.id));

	// Iteramos hasta punto fijo (en grafos pequeños converge en 1-2 pasadas)
	let changed = true;
	while (changed) {
		changed = false;
		const reachable = computeReachableEnabledStateIds(nextStates, nextBlocks, initialStateId);

		for (const st of nextStates) {
			if (st.enabled && !reachable.has(st.id)) {
				st.enabled = false;
				changed = true;
			}
		}

		const enabledStateIds = new Set(nextStates.filter((s) => s.enabled).map((s) => s.id));
		for (const b of nextBlocks) {
			if (!b.enabled) continue;
			const hasReachableSource = b.sourceStateIds.some((srcId) => reachable.has(srcId));
			const targetValid =
				hasValidBlockTarget(b, stateIdSet) &&
				(b.targetType !== 'state' || enabledStateIds.has(b.targetId));
			if (!hasReachableSource || !targetValid) {
				b.enabled = false;
				changed = true;
			}
		}
	}

	return { states: nextStates, blocks: nextBlocks };
}

/**
 * Reactiva en cascada hacia adelante un subárbol conectado a partir de `seedStateIds`,
 * encendiendo bloques conectados con destino válido y sus estados destino.
 */
function restoreDownstreamSubtree<S extends ActivatableState, B extends ActivatableBlock>(
	seedStateIds: string[],
	states: S[],
	blocks: B[]
): void {
	const byId = new Map(states.map((s) => [s.id, s]));
	const stateIdSet = new Set(states.map((s) => s.id));
	const visited = new Set<string>();
	const queue = [...seedStateIds];

	for (const id of seedStateIds) {
		const st = byId.get(id);
		if (st) {
			st.enabled = true;
			visited.add(id);
		}
	}

	while (queue.length > 0) {
		const curId = queue.shift()!;
		for (const b of blocks) {
			if (!b.sourceStateIds.includes(curId)) continue;
			if (!hasValidBlockTarget(b, stateIdSet)) continue;
			b.enabled = true;
			if (b.targetType === 'state' && b.targetId) {
				const target = byId.get(b.targetId);
				if (target && !visited.has(target.id)) {
					target.enabled = true;
					visited.add(target.id);
					queue.push(target.id);
				}
			}
		}
	}
}

/**
 * Alterna la activación de un estado aplicando cascada de apagado / restauración conectada.
 */
export function toggleStateWithCascade<S extends ActivatableState, B extends ActivatableBlock>(
	stateId: string,
	states: S[],
	blocks: B[],
	initialStateId: string
): { states: S[]; blocks: B[]; changed: boolean; reason?: string } {
	const check = canToggleStateActivation(stateId, states, blocks, initialStateId);
	if (!check.allowed) {
		return { states, blocks, changed: false, reason: check.reason };
	}

	const nextStates = states.map((s) => ({ ...s }));
	const nextBlocks = blocks.map((b) => ({ ...b }));
	const target = nextStates.find((s) => s.id === stateId)!;

	if (target.enabled) {
		target.enabled = false;
		const cascaded = cascadeDisableUnreachable(nextStates, nextBlocks, initialStateId);
		return { ...cascaded, changed: true };
	}

	// Encender: activar las transiciones entrantes desde estados alcanzables activos + restaurar rama
	const reachableBefore = computeReachableEnabledStateIds(nextStates, nextBlocks, initialStateId);
	target.enabled = true;
	for (const b of nextBlocks) {
		if (
			b.targetType === 'state' &&
			b.targetId === stateId &&
			b.sourceStateIds.some((srcId) => reachableBefore.has(srcId))
		) {
			b.enabled = true;
		}
	}
	restoreDownstreamSubtree([stateId], nextStates, nextBlocks);
	return { states: nextStates, blocks: nextBlocks, changed: true };
}

/**
 * Alterna la activación de un bloque de transición aplicando cascada de apagado / restauración conectada.
 */
export function toggleBlockWithCascade<S extends ActivatableState, B extends ActivatableBlock>(
	blockId: string,
	states: S[],
	blocks: B[],
	initialStateId: string
): { states: S[]; blocks: B[]; changed: boolean; reason?: string } {
	const check = canToggleBlockActivation(blockId, states, blocks, initialStateId);
	if (!check.allowed) {
		return { states, blocks, changed: false, reason: check.reason };
	}

	const nextStates = states.map((s) => ({ ...s }));
	const nextBlocks = blocks.map((b) => ({ ...b }));
	const block = nextBlocks.find((b) => b.id === blockId)!;

	if (block.enabled) {
		block.enabled = false;
		const cascaded = cascadeDisableUnreachable(nextStates, nextBlocks, initialStateId);
		return { ...cascaded, changed: true };
	}

	block.enabled = true;
	if (block.targetType === 'state' && block.targetId) {
		restoreDownstreamSubtree([block.targetId], nextStates, nextBlocks);
	}
	return { states: nextStates, blocks: nextBlocks, changed: true };
}
