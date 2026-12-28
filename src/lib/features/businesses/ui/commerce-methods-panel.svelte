<script lang="ts">
	import type {
		DeliveryMethod,
		PaymentMethod
	} from '../domain/commerce-methods.entity';
	import DeliveryMethodsSection from './delivery-methods-section.svelte';
	import PaymentMethodsSection from './payment-methods-section.svelte';

	let {
		businessId,
		currencySymbol = '$',
		deliveryMethods = $bindable<DeliveryMethod[]>([]),
		paymentMethods = $bindable<PaymentMethod[]>([])
	}: {
		businessId: string;
		currencySymbol?: string;
		deliveryMethods: DeliveryMethod[];
		paymentMethods: PaymentMethod[];
	} = $props();
</script>

<div class="space-y-6">
	<DeliveryMethodsSection
		{businessId}
		{currencySymbol}
		bind:deliveryMethods
	/>
	<PaymentMethodsSection
		{businessId}
		bind:paymentMethods
	/>
</div>
