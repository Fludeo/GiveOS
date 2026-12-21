import { describe, expect, it, vi } from 'vitest';
import type {
	SubscriptionAccount,
	SubscriptionPrice,
	SubscriptionProduct
} from '../domain/subscription.entity';
import { DEFAULT_PLAN_FEATURES } from '../domain/plan-features';
import { MercadoPagoPaymentGateway } from './mercadopago-payment.gateway';

const account: SubscriptionAccount = {
	id: 'acc-1',
	ownerUserId: 'owner-1',
	name: 'Pastelería Luna',
	countryCode: 'AR',
	billingEmail: 'owner@luna.com',
	taxId: null,
	featureOverrides: null,
	createdAt: new Date(),
	updatedAt: new Date()
};

const starterProduct: SubscriptionProduct = {
	id: 'prod-starter',
	code: 'starter',
	kind: 'plan',
	name: 'Starter',
	description: 'Ideal para un local',
	isActive: true,
	isDefaultFree: false,
	sortOrder: 2,
	features: DEFAULT_PLAN_FEATURES,
	creditsAmount: 0,
	referenceAmountUsdCents: 1500,
	createdAt: new Date(),
	updatedAt: new Date()
};

const prepaidPrice: SubscriptionPrice = {
	id: 'price-prepaid',
	productId: 'prod-starter',
	countryCode: 'AR',
	currency: 'ARS',
	provider: 'mercadopago',
	billingMode: 'prepaid',
	durationDays: 30,
	unitAmountCents: 1800000,
	version: 1,
	status: 'active',
	externalPriceId: null,
	createdAt: new Date()
};

const autoRenewPrice: SubscriptionPrice = {
	...prepaidPrice,
	id: 'price-auto',
	billingMode: 'auto_renew'
};

describe('MercadoPagoPaymentGateway', () => {
	it('creates a Checkout Pro preference with auto_return and notification_url on HTTPS', async () => {
		const fetchMock = vi.fn(async () =>
			new Response(
				JSON.stringify({
					id: 'pref_123',
					init_point: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref_123'
				}),
				{ status: 201 }
			)
		);

		const gateway = new MercadoPagoPaymentGateway({
			accessToken: 'TEST-123',
			fetchFn: fetchMock as unknown as typeof fetch
		});

		const result = await gateway.createOneTimeCheckout({
			paymentId: 'pay-1',
			idempotencyKey: 'idem-1',
			account,
			product: starterProduct,
			price: prepaidPrice,
			payerEmail: 'owner@luna.com',
			notificationUrl: 'https://staging.giveo.net/api/webhooks/mercadopago',
			successUrl: 'https://staging.giveo.net/plan?payment=success',
			failureUrl: 'https://staging.giveo.net/plan?payment=failure',
			pendingUrl: 'https://staging.giveo.net/plan?payment=pending'
		});

		expect(result.externalPaymentId).toBe('pref_123');
		expect(result.checkoutUrl).toContain('pref_123');
		expect(result.initialStatus).toBe('pending');

		const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.external_reference).toBe('pay-1');
		expect(body.items[0].unit_price).toBe(18000);
		expect(body.auto_return).toBe('approved');
		expect(body.notification_url).toBe(
			'https://staging.giveo.net/api/webhooks/mercadopago?source_news=webhooks'
		);
	});

	it('omits auto_return and notification_url on http://localhost URLs', async () => {
		const fetchMock = vi.fn(async () =>
			new Response(JSON.stringify({ id: 'pref_local', init_point: 'https://mp/local' }), {
				status: 200
			})
		);

		const gateway = new MercadoPagoPaymentGateway({
			accessToken: 'TEST-123',
			fetchFn: fetchMock as unknown as typeof fetch
		});

		await gateway.createOneTimeCheckout({
			paymentId: 'pay-local',
			idempotencyKey: 'idem-local',
			account,
			product: starterProduct,
			price: prepaidPrice,
			notificationUrl: 'http://localhost:5173/api/webhooks/mercadopago',
			successUrl: 'http://localhost:5173/plan?payment=success',
			failureUrl: 'http://localhost:5173/plan?payment=failure',
			pendingUrl: 'http://localhost:5173/plan?payment=pending'
		});

		const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		const body = JSON.parse(String(init.body));
		expect(body.auto_return).toBeUndefined();
		expect(body.notification_url).toBeUndefined();
	});

	it('creates a Preapproval recurring subscription checkout and supports cancellation', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						id: 'preapp_999',
						init_point: 'https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_id=preapp_999'
					}),
					{ status: 201 }
				)
			)
			.mockResolvedValueOnce(new Response(JSON.stringify({ id: 'preapp_999', status: 'cancelled' }), { status: 200 }));

		const gateway = new MercadoPagoPaymentGateway({
			accessToken: 'TEST-123',
			fetchFn: fetchMock as unknown as typeof fetch
		});

		const result = await gateway.createRecurringCheckout({
			paymentId: 'pay-sub-1',
			idempotencyKey: 'idem-sub-1',
			account,
			product: starterProduct,
			price: autoRenewPrice,
			payerEmail: 'owner@luna.com',
			successUrl: 'https://staging.giveo.net/plan?payment=success',
			failureUrl: 'https://staging.giveo.net/plan?payment=failure',
			pendingUrl: 'https://staging.giveo.net/plan?payment=pending'
		});

		expect(result.externalPaymentId).toBe('preapp_999');
		expect(result.checkoutUrl).toContain('preapp_999');

		const [createUrl, createInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
		expect(createUrl).toBe('https://api.mercadopago.com/preapproval');
		const createBody = JSON.parse(String(createInit.body));
		expect(createBody.status).toBe('pending');
		expect(createBody.auto_recurring).toEqual({
			frequency: 1,
			frequency_type: 'months',
			transaction_amount: 18000,
			currency_id: 'ARS'
		});

		await gateway.cancelSubscription('preapp_999');
		const [cancelUrl, cancelInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
		expect(cancelUrl).toBe('https://api.mercadopago.com/preapproval/preapp_999');
		expect(cancelInit.method).toBe('PUT');
		expect(JSON.parse(String(cancelInit.body))).toEqual({ status: 'cancelled' });
	});
});
