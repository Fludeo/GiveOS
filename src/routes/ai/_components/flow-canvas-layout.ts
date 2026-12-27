import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
import type { LayoutDirection, LayoutPreset } from './flow-canvas.types';

export function resolveLayoutDirection(preset: LayoutPreset): LayoutDirection {
	return preset === 'COMPACT' ? 'LR' : preset;
}

export function normalizeLayoutPreset(raw: string | null): LayoutPreset {
	if (raw === 'TB' || raw === 'LR' || raw === 'COMPACT') {
		return raw;
	}
	if (raw === 'RL') return 'LR';
	return 'TB';
}

export function computeStatePositions(
	stateList: AgentFlowState[],
	initId: string,
	preset: LayoutPreset = 'TB'
): Map<string, { x: number; y: number }> {
	const positions = new Map<string, { x: number; y: number }>();
	if (stateList.length === 0) return positions;

	const stateById = new Map(stateList.map((s) => [s.id, s]));
	const depthMap = new Map<string, number>();
	const queue: string[] = [];

	const startId = stateById.has(initId) ? initId : stateList[0].id;
	depthMap.set(startId, 0);
	queue.push(startId);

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
	for (const st of stateList) {
		if (!depthMap.has(st.id)) {
			maxDepth += 1;
			depthMap.set(st.id, maxDepth);
		}
	}

	const byDepth = new Map<number, AgentFlowState[]>();
	for (const st of stateList) {
		const d = depthMap.get(st.id) ?? 0;
		const bucket = byDepth.get(d) ?? [];
		bucket.push(st);
		byDepth.set(d, bucket);
	}

	for (const [depth, bucket] of byDepth.entries()) {
		bucket.forEach((st, colIdx) => {
			if (preset === 'LR') {
				positions.set(st.id, {
					x: depth * 560 + 220,
					y: colIdx * 300 + 80
				});
			} else if (preset === 'COMPACT') {
				positions.set(st.id, {
					x: depth * 390 + 140,
					y: colIdx * 230 + 60
				});
			} else {
				positions.set(st.id, {
					x: colIdx * 360 + 80,
					y: depth * 380 + 140
				});
			}
		});
	}

	return positions;
}

export function computeBlockPosition(
	sourceIds: string[],
	targetType: 'state' | 'flow' | null,
	targetId: string,
	statePosMap: Map<string, { x: number; y: number }>,
	fallbackIndex: number,
	dir: LayoutDirection = 'TB'
): { x: number; y: number } {
	const validSources = sourceIds
		.map((id) => statePosMap.get(id))
		.filter((p): p is { x: number; y: number } => Boolean(p));

	if (validSources.length === 0) {
		return dir === 'LR'
			? { x: 220 + fallbackIndex * 260, y: 420 }
			: { x: 460, y: 140 + fallbackIndex * 130 };
	}

	const avgSrcX = validSources.reduce((acc, p) => acc + p.x, 0) / validSources.length;
	const avgSrcY = validSources.reduce((acc, p) => acc + p.y, 0) / validSources.length;
	const targetPos = targetType === 'state' && targetId ? statePosMap.get(targetId) : undefined;

	if (dir === 'LR') {
		if (targetType === 'flow' || !targetPos) {
			return { x: Math.round(avgSrcX + 290), y: Math.round(avgSrcY + 50) };
		}
		if (targetPos.x <= avgSrcX) {
			return {
				x: Math.round((avgSrcX + targetPos.x) / 2 + 15),
				y: Math.round(Math.max(avgSrcY, targetPos.y) + 240)
			};
		}
		return {
			x: Math.round((avgSrcX + targetPos.x) / 2 + 15),
			y: Math.round((avgSrcY + targetPos.y) / 2 + 50)
		};
	}

	if (targetType === 'flow') {
		return { x: Math.round(avgSrcX + 320), y: Math.round(avgSrcY + 120) };
	}

	if (!targetPos) {
		return {
			x: Math.round(avgSrcX + 15),
			y: Math.round(avgSrcY + 215)
		};
	}

	if (targetPos.y <= avgSrcY) {
		const rightX = Math.max(avgSrcX, targetPos.x) + 330;
		const midY = (avgSrcY + targetPos.y) / 2 + 55;
		return { x: Math.round(rightX), y: Math.round(midY) };
	}

	return {
		x: Math.round((avgSrcX + targetPos.x) / 2 + 15),
		y: Math.round((avgSrcY + targetPos.y) / 2 + 55)
	};
}

export function computeNextStepPositions(
	sourcePos: { x: number; y: number },
	dir: LayoutDirection,
	siblingIndex: number
): { blockPos: { x: number; y: number }; statePos: { x: number; y: number } } {
	if (dir === 'LR') {
		const yOffset = siblingIndex * 240;
		return {
			blockPos: { x: Math.round(sourcePos.x + 280), y: Math.round(sourcePos.y + 45 + yOffset) },
			statePos: { x: Math.round(sourcePos.x + 560), y: Math.round(sourcePos.y + yOffset) }
		};
	}

	const xOffset = siblingIndex * 320;
	return {
		blockPos: { x: Math.round(sourcePos.x + 15 + xOffset), y: Math.round(sourcePos.y + 190) },
		statePos: { x: Math.round(sourcePos.x + xOffset), y: Math.round(sourcePos.y + 350) }
	};
}
