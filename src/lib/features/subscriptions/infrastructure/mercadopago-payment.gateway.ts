import type {
	CreateGatewayCheckoutInput,
	CreateGatewayCheckoutResult,
	IPaymentGateway
} from '../domain/payment-gateway.port';

export interface MercadoPagoPaymentDetails {
	id: string | number;
	status: string;
	status_detail?: string;
	external_reference?: string | null;
	transaction_amount: number;
	currency_id: string;
}

export interface MercadoPagoPreapprovalDetails {
	id: string;
	status: string;
	external_reference?: string | null;
	reason?: string;
	payer_email?: string;
	next_payment_date?: string | null;
	auto_recurring?: {
		frequency?: number;
		frequency_type?: string;
		transaction_amount?: number;
		currency_id?: string;
	};
}

export interface MercadoPagoAuthorizedPaymentDetails {
	id: string | number;
	preapproval_id: string;
	status: string;
	transaction_amount?: number;
	currency_id?: string;
	external_reference?: string | null;
	payment?: {
		id?: string | number;
		status?: string;
	};
}

function isHttpsUrl(url?: string | null): boolean {
	return Boolean(url && /^https:\/\//i.test(url.trim()));
}

function toMajorAmount(unitAmountCents: number): number {
	return Number((Math.max(0, unitAmountCents) / 100).toFixed(2));
}

function mapDurationToFrequency(durationDays: number | null): {
	frequency: number;
	frequency_type: 'months' | 'days';
} {
	if (!durationDays || durationDays === 30) {
		return { frequency: 1, frequency_type: 'months' };
	}
	if (durationDays === 90) {
		return { frequency: 3, frequency_type: 'months' };
	}
	if (durationDays === 365) {
		return { frequency: 12, frequency_type: 'months' };
	}
	return { frequency: Math.max(1, Math.floor(durationDays)), frequency_type: 'days' };
}

export class MercadoPagoPaymentGateway implements IPaymentGateway {
	readonly provider = 'mercadopago' as const;
	private readonly accessToken: string;
	private readonly apiBaseUrl: string;
	private readonly fetchFn: typeof fetch;
	private readonly testPayerEmail?: string;

	constructor(options: {
		accessToken: string;
		apiBaseUrl?: string;
		fetchFn?: typeof fetch;
		testPayerEmail?: string;
	}) {
		this.accessToken = options.accessToken.trim();
		this.apiBaseUrl = (options.apiBaseUrl || 'https://api.mercadopago.com').replace(/\/+$/, '');
		this.fetchFn = options.fetchFn ?? fetch;
		this.testPayerEmail = options.testPayerEmail?.trim() || undefined;
	}

	private resolvePayerEmail(email?: string | null): string | null {
		return this.testPayerEmail || email?.trim() || null;
	}

	private async requestJson<T>(
		path: string,
		init: RequestInit = {}
	): Promise<T> {
		const res = await this.fetchFn(`${this.apiBaseUrl}${path}`, {
			...init,
			headers: {
				Authorization: `Bearer ${this.accessToken}`,
				'Content-Type': 'application/json',
				...(init.headers ?? {})
			}
		});

		const text = await res.text();
		let parsed: Record<string, any> = {};
		try {
			parsed = text ? JSON.parse(text) : {};
		} catch {
			parsed = {};
		}

		if (!res.ok) {
			const detail =
				parsed?.message ||
				parsed?.error ||
				(Array.isArray(parsed?.cause) ? parsed.cause[0]?.description : null) ||
				res.statusText;
			throw new Error(`Mercado Pago API error (${res.status}): ${detail}`);
		}

		return parsed as T;
	}

	async createOneTimeCheckout(
		input: CreateGatewayCheckoutInput
	): Promise<CreateGatewayCheckoutResult> {
		const durationDays = input.price.durationDays ?? 30;
		const title =
			input.product.kind === 'credit_pack'
				? `GiveOS · ${input.product.name}`
				: `GiveOS · Plan ${input.product.name} (${durationDays} días)`;

		const payload: Record<string, unknown> = {
			items: [
				{
					id: input.price.id,
					title,
					description: input.product.description || title,
					quantity: 1,
					currency_id: input.price.currency.toUpperCase(),
					unit_price: toMajorAmount(input.price.unitAmountCents)
				}
			],
			external_reference: input.paymentId,
			back_urls: {
				success: input.successUrl,
				pending: input.pendingUrl,
				failure: input.failureUrl
			}
		};

		const payerEmail = this.resolvePayerEmail(input.payerEmail);
		if (payerEmail) {
			payload.payer = { email: payerEmail };
		}
		if (isHttpsUrl(input.successUrl)) {
			payload.auto_return = 'approved';
		}
		if (isHttpsUrl(input.notificationUrl)) {
			payload.notification_url = `${input.notificationUrl}?source_news=webhooks`;
		}

		const data = await this.requestJson<{
			id: string;
			init_point?: string;
			sandbox_init_point?: string;
		}>('/checkout/preferences', {
			method: 'POST',
			headers: {
				'X-Idempotency-Key': input.idempotencyKey
			},
			body: JSON.stringify(payload)
		});

		return {
			externalPaymentId: String(data.id),
			checkoutUrl: data.init_point ?? data.sandbox_init_point ?? null,
			initialStatus: 'pending'
		};
	}

	async createRecurringCheckout(
		input: CreateGatewayCheckoutInput
	): Promise<CreateGatewayCheckoutResult> {
		const { frequency, frequency_type } = mapDurationToFrequency(input.price.durationDays);
		const payload: Record<string, unknown> = {
			reason: `GiveOS · Plan ${input.product.name}`.slice(0, 60),
			external_reference: input.paymentId,
			auto_recurring: {
				frequency,
				frequency_type,
				transaction_amount: toMajorAmount(input.price.unitAmountCents),
				currency_id: input.price.currency.toUpperCase()
			},
			back_url: input.successUrl,
			status: 'pending'
		};

		const payerEmail = this.resolvePayerEmail(input.payerEmail);
		if (payerEmail) {
			payload.payer_email = payerEmail;
		}

		const data = await this.requestJson<{
			id: string;
			init_point?: string;
		}>('/preapproval', {
			method: 'POST',
			headers: {
				'X-Idempotency-Key': input.idempotencyKey
			},
			body: JSON.stringify(payload)
		});

		return {
			externalPaymentId: String(data.id),
			checkoutUrl: data.init_point ?? null,
			initialStatus: 'pending'
		};
	}

	async cancelSubscription(externalSubscriptionId: string): Promise<void> {
		await this.requestJson(`/preapproval/${encodeURIComponent(externalSubscriptionId)}`, {
			method: 'PUT',
			body: JSON.stringify({ status: 'cancelled' })
		});
	}

	async updateSubscriptionAmount(
		externalSubscriptionId: string,
		unitAmountCents: number
	): Promise<void> {
		await this.requestJson(`/preapproval/${encodeURIComponent(externalSubscriptionId)}`, {
			method: 'PUT',
			body: JSON.stringify({
				auto_recurring: {
					transaction_amount: toMajorAmount(unitAmountCents)
				}
			})
		});
	}

	async getPayment(mpPaymentId: string): Promise<MercadoPagoPaymentDetails> {
		return this.requestJson<MercadoPagoPaymentDetails>(
			`/v1/payments/${encodeURIComponent(mpPaymentId)}`
		);
	}

	async getPreapproval(preapprovalId: string): Promise<MercadoPagoPreapprovalDetails> {
		return this.requestJson<MercadoPagoPreapprovalDetails>(
			`/preapproval/${encodeURIComponent(preapprovalId)}`
		);
	}

	async getAuthorizedPayment(
		authorizedPaymentId: string
	): Promise<MercadoPagoAuthorizedPaymentDetails> {
		return this.requestJson<MercadoPagoAuthorizedPaymentDetails>(
			`/authorized_payments/${encodeURIComponent(authorizedPaymentId)}`
		);
	}
}
