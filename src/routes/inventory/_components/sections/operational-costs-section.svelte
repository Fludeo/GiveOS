<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { v7 as uuidv7 } from 'uuid';
	import type { OperationalCostResource } from '#lib/features/businesses/domain/business.entity';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import Coins from '@lucide/svelte/icons/coins';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';

	interface Props {
		businessId: string;
		businessName: string;
		savedCosts?: OperationalCostResource[] | null;
	}

	let { businessId, businessName, savedCosts }: Props = $props();

	let operationalCosts = $state<OperationalCostResource[]>([]);
	let isSaving = $state(false);

	$effect(() => {
		if (Array.isArray(savedCosts) && savedCosts.length > 0) {
			operationalCosts = JSON.parse(JSON.stringify(savedCosts));
		} else {
			operationalCosts = [
				{ id: 'labor_default', name: 'Mano de Obra (Pastelería)', type: 'active', ratePerHour: 50 },
				{ id: 'gas_default', name: 'Gas / Horno Principal', type: 'passive', ratePerHour: 15 }
			];
		}
	});

	const isUsingDefaults = $derived(!Array.isArray(savedCosts) || savedCosts.length === 0);
	const serializedCosts = $derived(JSON.stringify(operationalCosts));

	function addOperationalCost() {
		operationalCosts.push({
			id: uuidv7(),
			name: '',
			type: 'active',
			ratePerHour: 0
		});
	}

	function removeOperationalCost(index: number) {
		operationalCosts = operationalCosts.filter((_, i) => i !== index);
	}
</script>

<Card class="border-0 bg-transparent shadow-none sm:border sm:border-border sm:bg-card sm:shadow-xs">
	<CardHeader class="px-0 pt-0 pb-3 sm:p-6 sm:pb-4">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div class="space-y-1">
				<CardTitle class="flex items-center gap-2 text-base sm:text-xl">
					<Coins class="size-5 text-primary shrink-0" />
					<span>Costos y Tarifas Operativas</span>
				</CardTitle>
				<CardDescription class="text-xs sm:text-sm">
					Define recursos activos (mano de obra) y pasivos (horno, máquina, energía) para valorizar automáticamente los tiempos de tus recetas en {businessName}.
				</CardDescription>
			</div>

			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={addOperationalCost}
				class="h-10 sm:h-8 gap-1.5 shrink-0 cursor-pointer"
			>
				<Plus class="size-3.5" />
				<span>Agregar Recurso</span>
			</Button>
		</div>
	</CardHeader>

	<CardContent class="p-0 sm:p-6 sm:pt-4 space-y-5">
		{#if isUsingDefaults}
			<div class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
				Mostrando tarifas sugeridas por defecto. Personalízalas según tus costos reales y presiona <strong>Guardar Costos Operativos</strong> para aplicarlas.
			</div>
		{/if}

		<form
			method="POST"
			action="?/saveOperationalCosts"
			class="space-y-5"
			use:enhance={({ action }) => {
				isSaving = true;
				if (typeof window !== 'undefined') {
					const currentUrl = new URL(window.location.href);
					for (const [k, v] of currentUrl.searchParams.entries()) {
						if (!action.searchParams.has(k)) {
							action.searchParams.set(k, v);
						}
					}
				}
				return async ({ result }) => {
					isSaving = false;
					if (result.type === 'success') {
						toast.success(
							'Costos operativos guardados',
							'Las tarifas se actualizaron correctamente.'
						);
						await invalidateAll();
					} else if (result.type === 'failure') {
						const errMsg =
							(result.data as { error?: string } | undefined)?.error ??
							'Revisa los datos de los recursos antes de guardar.';
						toast.error('No se pudieron guardar', errMsg);
					}
				};
			}}
		>
			<input type="hidden" name="businessId" value={businessId} />
			<input type="hidden" name="operationalCostsJson" value={serializedCosts} />

			{#if operationalCosts.length === 0}
				<div class="rounded-xl border border-dashed border-border py-10 px-4 text-center text-sm text-muted-foreground">
					No hay recursos ni tarifas configuradas. Agrega tarifas de mano de obra o gas para costear tiempos de producción.
				</div>
			{:else}
				<div class="space-y-3">
					{#each operationalCosts as cost, idx (cost.id || idx)}
						<div class="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2.5">
							<div class="flex items-center justify-between gap-2 sm:hidden">
								<span class="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
									Recurso #{idx + 1}
								</span>
								<ActionMenu
									size="sm"
									items={[
										{
											label: 'Eliminar recurso',
											icon: Trash2,
											variant: 'destructive',
											holdToConfirm: true,
											onclick: () => removeOperationalCost(idx)
										}
									]}
								/>
							</div>

							<div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
								<div class="sm:col-span-5 space-y-1">
									<Label class="text-xs text-muted-foreground">Nombre del recurso</Label>
									<Input
										bind:value={cost.name}
										placeholder="Ej: Mano de Obra, Gas Horno, Luz"
										class="h-10 sm:h-9 text-base sm:text-sm bg-background"
										required
									/>
								</div>
								<div class="sm:col-span-3 space-y-1">
									<Label class="text-xs text-muted-foreground">Tipo de tiempo</Label>
									<select
										bind:value={cost.type}
										class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base sm:text-sm shadow-xs transition-[color,box-shadow] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
									>
										<option value="active">Activo (Mano de obra)</option>
										<option value="passive">Pasivo (Horno / Máquina)</option>
									</select>
								</div>
								<div class="sm:col-span-3 space-y-1">
									<Label class="text-xs text-muted-foreground">Tarifa ($ / hora)</Label>
									<div class="relative">
										<span class="absolute left-3 top-2.5 sm:top-2 text-xs text-muted-foreground">$</span>
										<Input
											type="number"
											step="0.01"
											min="0"
											bind:value={cost.ratePerHour}
											class="h-10 sm:h-9 pl-7 text-base sm:text-sm bg-background font-mono"
											required
										/>
									</div>
								</div>
								<div class="hidden sm:flex sm:col-span-1 justify-end">
									<ActionMenu
										size="sm"
										items={[
											{
												label: 'Eliminar recurso',
												icon: Trash2,
												variant: 'destructive',
												holdToConfirm: true,
												onclick: () => removeOperationalCost(idx)
											}
										]}
									/>
								</div>
							</div>
						</div>
					{/each}
				</div>
			{/if}

			<div class="flex justify-end border-t border-border/60 pt-4">
				<Button type="submit" disabled={isSaving} class="gap-1.5 cursor-pointer">
					{#if isSaving}
						<LoaderCircle class="size-4 animate-spin" />
						<span>Guardando...</span>
					{:else}
						<Check class="size-4" />
						<span>Guardar Costos Operativos</span>
					{/if}
				</Button>
			</div>
		</form>
	</CardContent>
</Card>
