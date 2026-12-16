export type TransactionRunner = <T>(fn: () => Promise<T>) => Promise<T>;

export const passthroughTransactionRunner: TransactionRunner = (fn) => fn();
