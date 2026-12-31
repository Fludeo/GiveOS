<script lang="ts">
	import type { CatalogProductWithPrices } from '../application/subscription-catalog.service';
	import {
		formatMinorCurrency,
		type PaymentProvider,
		type SubscriptionBillingMode
	} from '../domain/subscription.entity';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import { invalidateAll } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import Archive from '@lucide/svelte/icons/archive';

	let { catalog }: { catalog: CatalogProductWithPrices[] } = $props();

	let productId = $state('');
	let countryCode = $state('AR');
	let currency = $state('ARS');
	let provider = $state<PaymentProvider>('mercadopago');
	let billingMode = $state<SubscriptionBillingMode>('prepaid');
	let durationDays = $state('30');
	let majorAmount = $state('');
	let saving = $state(false);

	$effect(() => {
		if (!productId && catalog.length > 0) {
			const firstPaid = catalog.find((c) => !c.product.isDefaultFree);
			productId = firstPaid?.product.id ?? catalog[0].product.id;
		}
	});

	async function handleCreatePrice(e: SubmitEvent) {
		e.preventDefault();
		if (saving || !productId) return;
		saving = true;
		try {
			const cents = Math.max(0, Math.round((Number(majorAmount) || 0) * 100));
			const res = await fetch('/api/admin/subscriptions/prices', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					productId,
					countryCode: countryCode.trim().toUpperCase(),
					currency: currency.trim().toUpperCase(),
					provider,
					billingMode,
					durationDays: billingMode === 'one_time' ? null : Number(durationDays) || 30,
					unitAmountCents: cents
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo crear el precio', data?.error || 'Error.');
				return;
			}
			toast.success('Nueva versión creada', `Versión v${data.price.version} activada.`);
			majorAmount = '';
			await invalidateAll();
		} catch {
			toast.error('Error de red', 'No se pudo guardar el precio.');
		} finally {
			saving = false;
		}
	}

	async function handleArchive(priceId: string) {
		const res = await fetch('/api/admin/subscriptions/prices', {
			method: 'DELETE',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ priceId })
		});
		if (res.ok) {
			toast.success('Precio archivado', 'Ya no aparecerá disponible para nuevas compras.');
			await invalidateAll();
		}
	}
</script>

<div class="space-y-5">
	<Card>
		<CardHeader class="pb-3">
			<CardTitle class="text-base">Crear / Actualizar versión de precio</CardTitle>
		</CardHeader>
		<CardContent>
			<form onsubmit={handleCreatePrice} class="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 items-end text-xs">
				<div class="space-y-1">
					<Label>Plan / Pack</Label>
					<select
						bind:value={productId}
						class="h-9 w-full rounded-md border border-input bg-background px-2.5 text-base sm:text-xs"
					>
						{#each catalog.filter((c) => !c.product.isDefaultFree) as item (item.product.id)}
							<option value={item.product.id}>{item.product.name}</option>
						{/each}
					</select>
				</div>
				<div class="space-y-1">
					<Label>País (AR, DEFAULT)</Label>
					<Input bind:value={countryCode} placeholder="AR" required />
				</div>
				<div class="space-y-1">
					<Label>Moneda</Label>
					<Input bind:value={currency} placeholder="ARS" required />
				</div>
				<div class="space-y-1">
					<Label>Modo / Días</Label>
					<div class="flex gap-1.5">
						<select
							bind:value={billingMode}
							class="h-9 rounded-md border border-input bg-background px-2 text-base sm:text-xs"
						>
							<option value="prepaid">Período</option>
							<option value="one_time">Único</option>
							<option value="auto_renew">Auto</option>
						</select>
						{#if billingMode !== 'one_time'}
							<Input type="number" bind:value={durationDays} class="w-20" placeholder="30" />
						{/if}
					</div>
				</div>
				<div class="space-y-1">
					<Label>Monto (ej: 18000)</Label>
					<Input type="number" step="0.01" bind:value={majorAmount} placeholder="18000" required />
				</div>
				<Button type="submit" disabled={saving} class="gap-1.5 cursor-pointer">
					<Plus class="size-4" />
					<span>{saving ? 'Guardando...' : 'Publicar v+1'}</span>
				</Button>
			</form>
		</CardContent>
	</Card>

	<div class="space-y-3">
		{#each catalog.filter((c) => c.prices.length > 0) as item (item.product.id)}
			<Card>
				<CardHeader class="pb-2">
					<CardTitle class="text-sm">{item.product.name}</CardTitle>
				</CardHeader>
				<CardContent>
					<div class="divide-y divide-border/70 text-xs">
						{#each item.prices as price (price.id)}
							<div class="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
								<div class="flex flex-wrap items-center gap-2">
									<Badge variant={price.status === 'active' ? 'default' : 'outline'} class="text-[10px]">
										v{price.version} · {price.status}
									</Badge>
									<span class="font-semibold text-foreground">
										{price.countryCode} ({price.currency})
									</span>
									<span class="text-muted-foreground">
										{price.provider} · {price.billingMode}
										{price.durationDays ? ` · ${price.durationDays}d` : ''}
									</span>
								</div>
								<div class="flex items-center gap-2">
									<span class="font-bold tabular-nums text-foreground">
										{formatMinorCurrency(price.unitAmountCents, price.currency)}
									</span>
									{#if price.status === 'active'}
										<ActionMenu
											size="sm"
											items={[
												{
													label: 'Archivar versión',
													icon: Archive,
													variant: 'destructive',
													holdToConfirm: true,
													onclick: () => handleArchive(price.id)
												}
											]}
										/>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</CardContent>
			</Card>
		{/each}
	</div>
</div>
