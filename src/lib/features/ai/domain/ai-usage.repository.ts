import type { AiUsageSource } from '#lib/server/db/schema';

export interface InsertAiUsageRecord {
	businessId: string;
	source: AiUsageSource;
	sessionId: string | null;
	operation: string;
	promptPreview: string | null;
	toolsUsed: string[];
	rounds: number;
	provider: string;
	model: string;
	inputTokens: number;
	cachedTokens: number;
	outputTokens: number;
	totalTokens: number;
	creditsUsed: number;
}

export interface AiUsageBySourceRow {
	source: AiUsageSource;
	credits: number;
	totalTokens: number;
	inputTokens: number;
	cachedTokens: number;
	outputTokens: number;
}

export interface IAiUsageRepository {
	insert(record: InsertAiUsageRecord): Promise<void>;
	aggregateSince(businessId: string, since: Date): Promise<AiUsageBySourceRow[]>;
	deleteSince(businessId: string, since: Date): Promise<void>;
}
