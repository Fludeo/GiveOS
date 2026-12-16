export interface ReconcileExpiredStockResult {
	expiredBatchCount: number;
	totalLossCost: number;
}

export interface IStockExpiryCache {
	hasEarliest(businessId: string): boolean;
	getEarliest(businessId: string): number | null | undefined;
	setEarliest(businessId: string, expiresAtMs: number | null): void;
	getVersion(businessId: string): number;
	invalidate(businessId: string): void;
	clearAll(): void;
	getInFlight(businessId: string): Promise<ReconcileExpiredStockResult> | undefined;
	setInFlight(businessId: string, promise: Promise<ReconcileExpiredStockResult>): void;
	deleteInFlight(businessId: string, expected: Promise<ReconcileExpiredStockResult>): void;
}

export function createInMemoryExpiryCache(backing?: {
	inFlight: Map<string, Promise<ReconcileExpiredStockResult>>;
	earliest: Map<string, number | null>;
	version: Map<string, number>;
}): IStockExpiryCache {
	const inFlight = backing?.inFlight ?? new Map<string, Promise<ReconcileExpiredStockResult>>();
	const earliest = backing?.earliest ?? new Map<string, number | null>();
	const version = backing?.version ?? new Map<string, number>();

	return {
		hasEarliest: (businessId) => earliest.has(businessId),
		getEarliest: (businessId) => earliest.get(businessId),
		setEarliest: (businessId, ts) => {
			earliest.set(businessId, ts);
		},
		getVersion: (businessId) => version.get(businessId) ?? 0,
		invalidate: (businessId) => {
			earliest.delete(businessId);
			version.set(businessId, (version.get(businessId) ?? 0) + 1);
		},
		clearAll: () => {
			earliest.clear();
			version.clear();
		},
		getInFlight: (businessId) => inFlight.get(businessId),
		setInFlight: (businessId, promise) => {
			inFlight.set(businessId, promise);
		},
		deleteInFlight: (businessId, expected) => {
			if (inFlight.get(businessId) === expected) {
				inFlight.delete(businessId);
			}
		}
	};
}

const globalExpiryState = globalThis as unknown as {
	_inFlightExpiryReconciliations?: Map<string, Promise<ReconcileExpiredStockResult>>;
	_nextEarliestExpiresAtCache?: Map<string, number | null>;
	_expiryCacheVersion?: Map<string, number>;
};

export const defaultExpiryCache: IStockExpiryCache = createInMemoryExpiryCache({
	inFlight: (globalExpiryState._inFlightExpiryReconciliations ??= new Map()),
	earliest: (globalExpiryState._nextEarliestExpiresAtCache ??= new Map()),
	version: (globalExpiryState._expiryCacheVersion ??= new Map())
});
