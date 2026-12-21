import type {
	PaymentProvider,
	SubscriptionAccount,
	SubscriptionPaymentStatus,
	SubscriptionPrice,
	SubscriptionProduct
} from './subscription.entity';

export interface CreateGatewayCheckoutInput {
	paymentId: string;
	idempotencyKey: string;
	account: SubscriptionAccount;
	product: SubscriptionProduct;
	price: SubscriptionPrice;
	successUrl: string;
	failureUrl: string;
	pendingUrl: string;
}

export interface CreateGatewayCheckoutResult {
	externalPaymentId: string | null;
	checkoutUrl: string | null;
	initialStatus: SubscriptionPaymentStatus;
}

export interface IPaymentGateway {
	readonly provider: PaymentProvider;
	createOneTimeCheckout(input: CreateGatewayCheckoutInput): Promise<CreateGatewayCheckoutResult>;
}
