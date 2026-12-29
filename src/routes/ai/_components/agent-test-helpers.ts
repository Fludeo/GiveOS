import type { ChatAgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';

export interface TestTokenUsage {
	inputTokens: number;
	uncachedInputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	totalTokens: number;
}

export interface TestFlowTrace {
	flowId: string;
	flowName: string;
	stateId: string;
	stateName: string;
	variables: Record<string, string>;
	lifecycleLogs?: string[];
	transitionedTo?: {
		flowId: string;
		flowName: string;
		stateId: string;
		stateName: string;
	};
}

export interface TestChatMessageItem {
	id: string;
	role: 'user' | 'assistant';
	text: string;
	toolExecuted?: string;
	usage?: TestTokenUsage;
	flowTrace?: TestFlowTrace;
	durationMs?: number;
	provider?: string;
	model?: string;
}

export interface TestMediaOverride {
	imageCount?: number;
	audioCount?: number;
	videoCount?: number;
}

export interface TestTokenTotals {
	uncachedIn: number;
	cachedIn: number;
	out: number;
	total: number;
	costUsd: number;
}

export function buildInitialSandboxState(
	flowId: string,
	stateId: string | null
): ChatAgentFlowState | null {
	if (!flowId || !stateId) return null;
	return {
		activeFlowId: flowId,
		currentStateId: stateId,
		variables: {},
		updatedAt: new Date().toISOString()
	};
}

export function computeTestTokenTotals(messages: TestChatMessageItem[]): TestTokenTotals {
	let uncachedIn = 0;
	let cachedIn = 0;
	let out = 0;
	let total = 0;
	let costUsd = 0;

	for (const m of messages) {
		if (!m.usage) continue;
		uncachedIn += m.usage.uncachedInputTokens;
		cachedIn += m.usage.cachedTokens;
		out += m.usage.outputTokens;
		total += m.usage.totalTokens;

		if (m.provider === 'gemini') {
			costUsd +=
				(m.usage.uncachedInputTokens / 1_000_000) * 0.1 +
				(m.usage.cachedTokens / 1_000_000) * 0.025 +
				(m.usage.outputTokens / 1_000_000) * 0.4;
		}
	}

	return { uncachedIn, cachedIn, out, total, costUsd };
}

export function formatTestNumber(n: number): string {
	return new Intl.NumberFormat('es-AR').format(n);
}
