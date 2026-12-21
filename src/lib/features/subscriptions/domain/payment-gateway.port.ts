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
	payerEmail?: string | null;
	notificationUrl?: string | null;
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
	createRecurringCheckout?(input: CreateGatewayCheckoutInput): Promise<CreateGatewayCheckoutResult>;
	cancelSubscription?(externalSubscriptionId: string): Promise<void>;
	updateSubscriptionAmount?(externalSubscriptionId: string, unitAmountCents: number): Promise<void>;
}
