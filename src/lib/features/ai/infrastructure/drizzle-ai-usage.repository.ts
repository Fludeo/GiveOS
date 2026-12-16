import { and, eq, gte, sql } from 'drizzle-orm';
import { getDb, type AppDb } from '#lib/server/db';
import { aiUsageLedger } from '#lib/server/db/schema';
import type {
	AiUsageBySourceRow,
	IAiUsageRepository,
	InsertAiUsageRecord
} from '../domain/ai-usage.repository';

export class DrizzleAiUsageRepository implements IAiUsageRepository {
	constructor(private readonly dbProvider: () => AppDb = getDb) {}

	private get db(): AppDb {
		return this.dbProvider();
	}

	async insert(record: InsertAiUsageRecord): Promise<void> {
		await this.db.insert(aiUsageLedger).values(record);
	}

	async aggregateSince(businessId: string, since: Date): Promise<AiUsageBySourceRow[]> {
		const rows = await this.db
			.select({
				source: aiUsageLedger.source,
				credits: sql<number>`coalesce(sum(${aiUsageLedger.creditsUsed}), 0)::int`,
				totalTokens: sql<number>`coalesce(sum(${aiUsageLedger.totalTokens}), 0)::int`,
				inputTokens: sql<number>`coalesce(sum(${aiUsageLedger.inputTokens}), 0)::int`,
				cachedTokens: sql<number>`coalesce(sum(${aiUsageLedger.cachedTokens}), 0)::int`,
				outputTokens: sql<number>`coalesce(sum(${aiUsageLedger.outputTokens}), 0)::int`
			})
			.from(aiUsageLedger)
			.where(and(eq(aiUsageLedger.businessId, businessId), gte(aiUsageLedger.createdAt, since)))
			.groupBy(aiUsageLedger.source);

		return rows.map((r) => ({
			source: r.source,
			credits: Number(r.credits || 0),
			totalTokens: Number(r.totalTokens || 0),
			inputTokens: Number(r.inputTokens || 0),
			cachedTokens: Number(r.cachedTokens || 0),
			outputTokens: Number(r.outputTokens || 0)
		}));
	}

	async deleteSince(businessId: string, since: Date): Promise<void> {
		await this.db
			.delete(aiUsageLedger)
			.where(and(eq(aiUsageLedger.businessId, businessId), gte(aiUsageLedger.createdAt, since)));
	}
}
