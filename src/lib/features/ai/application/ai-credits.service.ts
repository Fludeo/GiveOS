import type { AiUsageSource } from '#lib/server/db/schema';
import type { IAiUsageRepository } from '../domain/ai-usage.repository';
import { DrizzleAiUsageRepository } from '../infrastructure/drizzle-ai-usage.repository';

/** 1 crédito = 1.000 tokens efectivos (redondeo hacia arriba cuando hay consumo). */
export const TOKENS_PER_CREDIT = 1000;
/** Peso de tokens cacheados (en Gemini cuestan ~90% menos que los tokens nuevos). */
export const CACHED_TOKEN_WEIGHT = 0.1;
/** Cupo mensual por defecto para el plan básico (5.000 créditos = 5.000.000 tokens efectivos/mes). */
export const DEFAULT_MONTHLY_CREDITS_LIMIT = 5000;

export function computeCreditsFromTokens(totalTokens: number): number {
	if (!Number.isFinite(totalTokens) || totalTokens <= 0) return 0;
	return Math.max(1, Math.ceil(totalTokens / TOKENS_PER_CREDIT));
}

export function computeEffectiveBillableTokens(params: {
	inputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	totalTokens: number;
}): number {
	const input = Math.max(0, params.inputTokens || 0);
	const cached = Math.min(input, Math.max(0, params.cachedTokens || 0));
	const output = Math.max(0, params.outputTokens || 0);
	if (input === 0 && output === 0) {
		return Math.max(0, Math.round(params.totalTokens || 0));
	}
	const uncachedInput = Math.max(0, input - cached);
	return Math.round(uncachedInput + cached * CACHED_TOKEN_WEIGHT + output);
}

export interface RecordAiUsageInput {
	businessId: string;
	source: AiUsageSource;
	sessionId?: string | null;
	operation?: string;
	promptPreview?: string | null;
	toolsUsed?: string[];
	rounds?: number;
	provider: string;
	model: string;
	inputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	totalTokens: number;
}

export interface MonthlyAiCreditsWalletInfo {
	planName: string;
	planCode: string;
	planCycleRemaining: number;
	planCycleTotal: number;
	packRemaining: number;
	packTotal: number;
	totalRemaining: number;
	nextExpirationAt: string | null;
}

export interface MonthlyAiCreditsSummary {
	periodStart: string;
	creditsUsed: number;
	monthlyLimit: number;
	percentUsed: number;
	tokensPerCredit: number;
	totalTokens: number;
	inputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	bySource: {
		assistant: { credits: number; tokens: number };
		bot: { credits: number; tokens: number };
	};
	wallet?: MonthlyAiCreditsWalletInfo | null;
}

export interface AiCreditsServiceDeps {
	onCreditsRecorded?: (businessId: string, creditsUsed: number) => Promise<void>;
	getWalletForBusiness?: (businessId: string) => Promise<MonthlyAiCreditsWalletInfo | null>;
}

export interface AiCreditsService {
	recordAiUsage(input: RecordAiUsageInput): Promise<void>;
	getMonthlyAiCreditsSummary(
		businessId: string,
		monthlyLimit?: number
	): Promise<MonthlyAiCreditsSummary>;
	resetMonthlyAiCredits(
		businessId: string,
		monthlyLimit?: number
	): Promise<MonthlyAiCreditsSummary>;
}

export function createAiCreditsService(
	repo: IAiUsageRepository,
	deps: AiCreditsServiceDeps = {}
): AiCreditsService {
	const recordUsage = async (input: RecordAiUsageInput): Promise<void> => {
		const totalTokens = Math.max(
			0,
			Math.round(input.totalTokens || input.inputTokens + input.outputTokens)
		);
		if (!input.businessId || totalTokens <= 0) return;

		const effectiveTokens = computeEffectiveBillableTokens({
			inputTokens: input.inputTokens,
			cachedTokens: input.cachedTokens,
			outputTokens: input.outputTokens,
			totalTokens
		});
		const creditsUsed = computeCreditsFromTokens(effectiveTokens);
		const cleanPromptPreview = input.promptPreview
			? input.promptPreview.replace(/\s+/g, ' ').trim().slice(0, 200)
			: null;
		const cleanToolsUsed = Array.isArray(input.toolsUsed)
			? input.toolsUsed.filter((t): t is string => typeof t === 'string' && t.length > 0)
			: [];
		try {
			await repo.insert({
				businessId: input.businessId,
				source: input.source,
				sessionId: input.sessionId ?? null,
				operation: input.operation || 'chat',
				promptPreview: cleanPromptPreview,
				toolsUsed: cleanToolsUsed,
				rounds: Math.max(1, Math.round(input.rounds || 1)),
				provider: input.provider || 'gemini',
				model: input.model || '',
				inputTokens: Math.max(0, Math.round(input.inputTokens || 0)),
				cachedTokens: Math.max(0, Math.round(input.cachedTokens || 0)),
				outputTokens: Math.max(0, Math.round(input.outputTokens || 0)),
				totalTokens,
				creditsUsed
			});
			if (deps.onCreditsRecorded && creditsUsed > 0) {
				await deps.onCreditsRecorded(input.businessId, creditsUsed).catch((err) => {
					console.warn('[ai-credits] No se pudo descontar de la billetera FIFO:', err);
				});
			}
		} catch (err) {
			console.warn('[ai-credits] No se pudo registrar uso de IA:', err);
		}
	};

	const getMonthlySummary = async (
		businessId: string,
		monthlyLimit: number = DEFAULT_MONTHLY_CREDITS_LIMIT
	): Promise<MonthlyAiCreditsSummary> => {
		const now = new Date();
		const periodStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
		const rows = await repo.aggregateSince(businessId, periodStart);

		let creditsUsed = 0;
		let totalTokens = 0;
		let inputTokens = 0;
		let cachedTokens = 0;
		let outputTokens = 0;
		const bySource = {
			assistant: { credits: 0, tokens: 0 },
			bot: { credits: 0, tokens: 0 }
		};

		for (const r of rows) {
			const c = Number(r.credits || 0);
			const t = Number(r.totalTokens || 0);
			creditsUsed += c;
			totalTokens += t;
			inputTokens += Number(r.inputTokens || 0);
			cachedTokens += Number(r.cachedTokens || 0);
			outputTokens += Number(r.outputTokens || 0);
			if (r.source === 'assistant') {
				bySource.assistant = { credits: c, tokens: t };
			} else if (r.source === 'bot') {
				bySource.bot = { credits: c, tokens: t };
			}
		}

		let wallet: MonthlyAiCreditsWalletInfo | null = null;
		if (deps.getWalletForBusiness) {
			try {
				wallet = await deps.getWalletForBusiness(businessId);
			} catch (err) {
				console.warn('[ai-credits] No se pudo consultar billetera:', err);
			}
		}

		const resolvedLimit =
			wallet && wallet.planCycleTotal > 0 ? wallet.planCycleTotal : monthlyLimit;
		const safeLimit = Math.max(1, resolvedLimit);
		const usedInCycle = wallet
			? Math.max(0, wallet.planCycleTotal - wallet.planCycleRemaining)
			: creditsUsed;
		const percentUsed = Math.min(100, Math.round((usedInCycle / safeLimit) * 100));

		return {
			periodStart: periodStart.toISOString(),
			creditsUsed: wallet ? usedInCycle : creditsUsed,
			monthlyLimit: safeLimit,
			percentUsed,
			tokensPerCredit: TOKENS_PER_CREDIT,
			totalTokens,
			inputTokens,
			cachedTokens,
			outputTokens,
			bySource,
			wallet
		};
	};

	const resetMonthly = async (
		businessId: string,
		monthlyLimit: number = DEFAULT_MONTHLY_CREDITS_LIMIT
	): Promise<MonthlyAiCreditsSummary> => {
		const now = new Date();
		const periodStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
		await repo.deleteSince(businessId, periodStart);
		return getMonthlySummary(businessId, monthlyLimit);
	};

	return {
		recordAiUsage: recordUsage,
		getMonthlyAiCreditsSummary: getMonthlySummary,
		resetMonthlyAiCredits: resetMonthly
	};
}

const defaultAiCreditsService = createAiCreditsService(new DrizzleAiUsageRepository());

/**
 * Registra el consumo de tokens/créditos de una llamada a IA.
 * Nunca lanza error para no interrumpir la respuesta al usuario.
 */
export async function recordAiUsage(input: RecordAiUsageInput): Promise<void> {
	return defaultAiCreditsService.recordAiUsage(input);
}

export async function getMonthlyAiCreditsSummary(
	businessId: string,
	monthlyLimit: number = DEFAULT_MONTHLY_CREDITS_LIMIT
): Promise<MonthlyAiCreditsSummary> {
	return defaultAiCreditsService.getMonthlyAiCreditsSummary(businessId, monthlyLimit);
}

/**
 * Resetea el consumo de IA del mes actual para un negocio (uso en pruebas).
 */
export async function resetMonthlyAiCredits(
	businessId: string,
	monthlyLimit: number = DEFAULT_MONTHLY_CREDITS_LIMIT
): Promise<MonthlyAiCreditsSummary> {
	return defaultAiCreditsService.resetMonthlyAiCredits(businessId, monthlyLimit);
}
