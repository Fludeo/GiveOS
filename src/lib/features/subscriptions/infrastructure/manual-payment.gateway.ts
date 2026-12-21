import type {
	CreateGatewayCheckoutInput,
	CreateGatewayCheckoutResult,
	IPaymentGateway
} from '../domain/payment-gateway.port';

export class ManualPaymentGateway implements IPaymentGateway {
	readonly provider = 'manual' as const;

	async createOneTimeCheckout(
		input: CreateGatewayCheckoutInput
	): Promise<CreateGatewayCheckoutResult> {
		return {
			externalPaymentId: `manual_${input.paymentId}`,
			checkoutUrl: null,
			initialStatus: 'pending'
		};
	}

	async createRecurringCheckout(
		input: CreateGatewayCheckoutInput
	): Promise<CreateGatewayCheckoutResult> {
		return {
			externalPaymentId: `manual_sub_${input.paymentId}`,
			checkoutUrl: null,
			initialStatus: 'pending'
		};
	}
}
