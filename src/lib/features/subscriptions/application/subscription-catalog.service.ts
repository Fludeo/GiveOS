import type { TransactionRunner } from '#lib/shared/kernel';
import {
	resolveCatalogPricesForCountry,
	type SubscriptionPrice,
	type SubscriptionProduct
} from '../domain/subscription.entity';
import type {
	CreatePriceVersionInput,
	ISubscriptionRepository,
	SaveProductInput
} from '../domain/subscription.repository';

export interface CatalogProductWithPrices {
	product: SubscriptionProduct;
	prices: SubscriptionPrice[];
}

export class SubscriptionCatalogService {
	constructor(
		private readonly repo: ISubscriptionRepository,
		private readonly runInTransaction: TransactionRunner
	) {}

	async listCatalogForCountry(countryCode: string): Promise<CatalogProductWithPrices[]> {
		const [products, prices] = await Promise.all([
			this.repo.listProducts({ activeOnly: true }),
			this.repo.listPrices({ status: 'active' })
		]);

		const resolvedPrices = resolveCatalogPricesForCountry(prices, countryCode);
		return products.map((product) => ({
			product,
			prices: resolvedPrices.filter((p) => p.productId === product.id)
		}));
	}

	async listAllProductsWithPrices(): Promise<CatalogProductWithPrices[]> {
		const [products, prices] = await Promise.all([
			this.repo.listProducts({ activeOnly: false }),
			this.repo.listPrices()
		]);
		return products.map((product) => ({
			product,
			prices: prices.filter((p) => p.productId === product.id)
		}));
	}

	async saveProduct(actorUserId: string, input: SaveProductInput): Promise<SubscriptionProduct> {
		if (!input.code.trim()) {
			throw new Error('El código del plan/producto es obligatorio.');
		}
		if (!input.name.trim()) {
			throw new Error('El nombre del plan/producto es obligatorio.');
		}

		return this.runInTransaction(async () => {
			const saved = await this.repo.saveProduct(input);
			await this.repo.insertAuditLog({
				actorUserId,
				action: input.id ? 'product_updated' : 'product_created',
				entityType: 'subscription_product',
				entityId: saved.id,
				payload: {
					code: saved.code,
					kind: saved.kind,
					features: saved.features,
					creditsAmount: saved.creditsAmount
				}
			});
			return saved;
		});
	}

	async createPriceVersion(
		actorUserId: string,
		input: CreatePriceVersionInput
	): Promise<SubscriptionPrice> {
		const product = await this.repo.findProductById(input.productId);
		if (!product) {
			throw new Error('El plan o pack seleccionado no existe.');
		}
		if (!Number.isFinite(input.unitAmountCents) || input.unitAmountCents < 0) {
			throw new Error('El monto del precio debe ser mayor o igual a 0.');
		}

		return this.runInTransaction(async () => {
			const created = await this.repo.createPriceVersion(input);
			await this.repo.insertAuditLog({
				actorUserId,
				action: 'price_version_created',
				entityType: 'subscription_price',
				entityId: created.id,
				payload: {
					productId: created.productId,
					countryCode: created.countryCode,
					currency: created.currency,
					provider: created.provider,
					billingMode: created.billingMode,
					durationDays: created.durationDays,
					unitAmountCents: created.unitAmountCents,
					version: created.version
				}
			});
			return created;
		});
	}

	async archivePrice(actorUserId: string, priceId: string): Promise<void> {
		const existing = await this.repo.findPriceById(priceId);
		if (!existing) {
			throw new Error('Precio no encontrado.');
		}
		await this.runInTransaction(async () => {
			await this.repo.archivePrice(priceId);
			await this.repo.insertAuditLog({
				actorUserId,
				action: 'price_archived',
				entityType: 'subscription_price',
				entityId: priceId,
				payload: {
					productId: existing.productId,
					countryCode: existing.countryCode,
					version: existing.version
				}
			});
		});
	}
}
