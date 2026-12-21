<script lang="ts">
	import type { CatalogProductWithPrices } from '../application/subscription-catalog.service';
	import {
		DEFAULT_PLAN_FEATURES,
		PLAN_FEATURE_DEFINITIONS,
		type PlanFeatures
	} from '../domain/plan-features';
	import type { SubscriptionProduct, SubscriptionProductKind } from '../domain/subscription.entity';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import { invalidateAll } from '$app/navigation';
	import Plus from '@lucide/svelte/icons/plus';
	import Pencil from '@lucide/svelte/icons/pencil';
	import X from '@lucide/svelte/icons/x';

	let { catalog }: { catalog: CatalogProductWithPrices[] } = $props();

	let editingProduct = $state<SubscriptionProduct | null>(null);
	let showModal = $state(false);
	let saving = $state(false);

	let code = $state('');
	let kind = $state<SubscriptionProductKind>('plan');
	let name = $state('');
	let description = $state('');
	let isActive = $state(true);
	let isDefaultFree = $state(false);
	let sortOrder = $state(10);
	let creditsAmount = $state(0);
	let referenceUsd = $state(0);
	let features = $state<PlanFeatures>({ ...DEFAULT_PLAN_FEATURES });

	function openNew() {
		editingProduct = null;
		code = '';
		kind = 'plan';
		name = '';
		description = '';
		isActive = true;
		isDefaultFree = false;
		sortOrder = 10;
		creditsAmount = 0;
		referenceUsd = 0;
		features = { ...DEFAULT_PLAN_FEATURES };
		showModal = true;
	}

	function openEdit(product: SubscriptionProduct) {
		editingProduct = product;
		code = product.code;
		kind = product.kind;
		name = product.name;
		description = product.description;
		isActive = product.isActive;
		isDefaultFree = product.isDefaultFree;
		sortOrder = product.sortOrder;
		creditsAmount = product.creditsAmount;
		referenceUsd = Number((product.referenceAmountUsdCents / 100).toFixed(2));
		features = { ...product.features };
		showModal = true;
	}

	async function handleSave(e: SubmitEvent) {
		e.preventDefault();
		if (saving) return;
		saving = true;
		try {
			const res = await fetch('/api/admin/subscriptions/plans', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					id: editingProduct?.id,
					code: code.trim().toLowerCase(),
					kind,
					name: name.trim(),
					description: description.trim(),
					isActive,
					isDefaultFree,
					sortOrder: Number(sortOrder) || 0,
					creditsAmount: Math.max(0, Math.floor(Number(creditsAmount) || 0)),
					referenceAmountUsdCents: Math.max(0, Math.round((Number(referenceUsd) || 0) * 100)),
					features
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('Error guardando', data?.error || 'Revisa los datos.');
				return;
			}
			toast.success('Catálogo actualizado', `Se guardó "${data.product.name}".`);
			showModal = false;
			await invalidateAll();
		} catch {
			toast.error('Error de red', 'No se pudo guardar.');
		} finally {
			saving = false;
		}
	}
</script>

<div class="space-y-4">
	<div class="flex items-center justify-between gap-3">
		<div>
			<h2 class="text-base font-bold text-foreground">Planes y Packs globales</h2>
			<p class="text-xs text-muted-foreground">
				Cualquier cambio aquí aplica globalmente a todos los clientes en ese plan.
			</p>
		</div>
		<Button type="button" size="sm" onclick={openNew} class="gap-1.5 cursor-pointer">
			<Plus class="size-4" />
			<span>Nuevo plan / pack</span>
		</Button>
	</div>

	<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
		{#each catalog as item (item.product.id)}
			{@const p = item.product}
			<Card>
				<CardHeader class="pb-3">
					<div class="flex items-start justify-between gap-2">
						<div>
							<div class="flex items-center gap-2">
								<CardTitle class="text-sm">{p.name}</CardTitle>
								<Badge variant="outline" class="font-mono text-[10px]">{p.code}</Badge>
							</div>
							<CardDescription class="text-xs mt-1">{p.description}</CardDescription>
						</div>
						<ActionMenu
							size="sm"
							items={[
								{
									label: 'Editar plan / pack',
									icon: Pencil,
									onclick: () => openEdit(p)
								}
							]}
						/>
					</div>
				</CardHeader>
				<CardContent class="space-y-2 text-xs">
					<div class="flex flex-wrap gap-1.5">
						<Badge variant={p.kind === 'plan' ? 'default' : 'secondary'} class="text-[10px]">
							{p.kind === 'plan' ? 'Plan' : p.kind === 'credit_pack' ? 'Pack Créditos' : 'Add-on'}
						</Badge>
						{#if !p.isActive}
							<Badge variant="destructive" class="text-[10px]">Archivado</Badge>
						{/if}
						{#if p.isDefaultFree}
							<Badge variant="outline" class="text-[10px]">Default Free</Badge>
						{/if}
					</div>
					{#if p.kind === 'credit_pack'}
						<p class="font-semibold text-foreground tabular-nums">
							+{p.creditsAmount.toLocaleString('es-AR')} créditos IA
						</p>
					{:else}
						<p class="text-muted-foreground tabular-nums">
							{p.features.monthlyAiCredits.toLocaleString('es-AR')} créd/mes ·{' '}
							{p.features.maxBusinesses ?? '∞'} sucursales ·{' '}
							{p.features.maxTeamMembers ?? '∞'} miembros
						</p>
					{/if}
				</CardContent>
			</Card>
		{/each}
	</div>
</div>

{#if showModal}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
	>
		<div class="w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-border bg-card shadow-xl">
			<div class="flex items-center justify-between border-b border-border px-5 py-4">
				<h3 class="text-base font-bold text-foreground">
					{editingProduct ? `Editar ${editingProduct.name}` : 'Nuevo plan o pack'}
				</h3>
				<Button type="button" variant="ghost" size="icon" class="size-8" onclick={() => (showModal = false)}>
					<X class="size-4" />
				</Button>
			</div>

			<form onsubmit={handleSave} class="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
				<div class="grid gap-3 sm:grid-cols-2">
					<div class="space-y-1">
						<Label for="plan-code">Código único</Label>
						<Input id="plan-code" bind:value={code} placeholder="ej: pro" required />
					</div>
					<div class="space-y-1">
						<Label for="plan-name">Nombre visible</Label>
						<Input id="plan-name" bind:value={name} placeholder="ej: Pro" required />
					</div>
				</div>

				<div class="space-y-1">
					<Label for="plan-desc">Descripción</Label>
					<Input id="plan-desc" bind:value={description} />
				</div>

				<div class="grid gap-3 sm:grid-cols-3">
					<div class="space-y-1">
						<Label for="plan-kind">Tipo</Label>
						<select
							id="plan-kind"
							bind:value={kind}
							class="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
						>
							<option value="plan">Plan</option>
							<option value="credit_pack">Pack Créditos</option>
							<option value="addon">Add-on</option>
						</select>
					</div>
					<div class="space-y-1">
						<Label for="plan-ref-usd">Ref. USD</Label>
						<Input id="plan-ref-usd" type="number" step="0.01" bind:value={referenceUsd} />
					</div>
					<div class="space-y-1">
						<Label for="plan-sort">Orden</Label>
						<Input id="plan-sort" type="number" bind:value={sortOrder} />
					</div>
				</div>

				{#if kind === 'credit_pack'}
					<div class="space-y-1">
						<Label for="pack-credits">Créditos que otorga el pack</Label>
						<Input id="pack-credits" type="number" bind:value={creditsAmount} required />
					</div>
				{:else}
					<div class="space-y-2 border-t border-border pt-3">
						<p class="font-semibold text-foreground">Features y Límites</p>
						<div class="grid gap-2.5 sm:grid-cols-2">
							{#each PLAN_FEATURE_DEFINITIONS as def (def.key)}
								{#if def.kind === 'boolean'}
									<label class="flex items-center gap-2 rounded-lg border border-border p-2.5 cursor-pointer">
										<input
											type="checkbox"
											checked={Boolean(features[def.key])}
											onchange={(e) => {
												(features as unknown as Record<string, unknown>)[def.key] = (
													e.currentTarget as HTMLInputElement
												).checked;
											}}
										/>
										<span>{def.label}</span>
									</label>
								{:else}
									<div class="space-y-1">
										<Label>{def.label}</Label>
										<Input
											type="number"
											value={features[def.key] === null ? '' : String(features[def.key])}
											placeholder="Ilimitado"
											oninput={(e) => {
												const raw = (e.currentTarget as HTMLInputElement).value.trim();
												(features as unknown as Record<string, unknown>)[def.key] =
													raw === '' ? (def.key === 'monthlyAiCredits' ? 0 : null) : Number(raw);
											}}
										/>
									</div>
								{/if}
							{/each}
						</div>
					</div>
				{/if}

				<div class="flex flex-wrap gap-4 border-t border-border pt-3">
					<label class="flex items-center gap-2 cursor-pointer">
						<input type="checkbox" bind:checked={isActive} />
						<span>Activo en catálogo</span>
					</label>
					<label class="flex items-center gap-2 cursor-pointer">
						<input type="checkbox" bind:checked={isDefaultFree} />
						<span>Plan Free por defecto</span>
					</label>
				</div>

				<div class="flex justify-end gap-2 border-t border-border pt-4">
					<Button type="button" variant="outline" onclick={() => (showModal = false)}>Cancelar</Button>
					<Button type="submit" disabled={saving} class="cursor-pointer">
						{saving ? 'Guardando...' : 'Guardar cambios'}
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}
