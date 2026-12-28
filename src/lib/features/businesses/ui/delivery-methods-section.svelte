<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Package from '@lucide/svelte/icons/package';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Store from '@lucide/svelte/icons/store';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Truck from '@lucide/svelte/icons/truck';
	import X from '@lucide/svelte/icons/x';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import { Switch } from '#lib/components/ui/switch';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import {
		DEFAULT_DELIVERY_METHODS,
		DELIVERY_METHOD_TYPE_META,
		formatDeliveryCostLabel,
		type DeliveryMethod
	} from '../domain/commerce-methods.entity';
	import {
		createEmptyDeliveryDraft,
		deliveryMethodToDraft,
		generateUniqueId,
		parseFixedCost,
		putCommerceMethodsPayload,
		type DeliveryDraft
	} from './commerce-methods-drafts';
	import DeliveryMethodForm from './delivery-method-form.svelte';

	let {
		businessId,
		currencySymbol = '$',
		deliveryMethods = $bindable<DeliveryMethod[]>([])
	}: {
		businessId: string;
		currencySymbol?: string;
		deliveryMethods: DeliveryMethod[];
	} = $props();

	let deliverySaveVersion = 0;
	let isSavingDelivery = $state(false);
	let showAddDelivery = $state(false);
	let newDeliveryDraft = $state<DeliveryDraft>(createEmptyDeliveryDraft('pickup'));
	let editingDeliveryId = $state<string | null>(null);
	let editingDeliveryDraft = $state<DeliveryDraft | null>(null);

	let lastBusinessId = $state<string | null>(null);
	$effect(() => {
		if (businessId !== lastBusinessId) {
			lastBusinessId = businessId;
			showAddDelivery = false;
			editingDeliveryId = null;
			editingDeliveryDraft = null;
		}
	});

	async function persistDeliveryMethods(
		nextList: DeliveryMethod[],
		successTitle: string,
		successMessage: string,
		silent = false
	): Promise<boolean> {
		const previous = deliveryMethods;
		deliveryMethods = nextList;
		const version = ++deliverySaveVersion;
		isSavingDelivery = true;
		try {
			const result = await putCommerceMethodsPayload(
				{ businessId, deliveryMethods: nextList },
				'No se pudieron guardar los métodos de entrega.'
			);
			if (version === deliverySaveVersion) {
				if (result.deliveryMethods) {
					deliveryMethods = result.deliveryMethods;
				}
				if (!silent) {
					toast.success(successTitle, successMessage);
				}
			}
			return true;
		} catch (err) {
			if (version === deliverySaveVersion) {
				deliveryMethods = previous;
				toast.error(
					'Error al guardar entregas',
					err instanceof Error ? err.message : 'No se pudieron guardar los métodos de entrega.'
				);
			}
			return false;
		} finally {
			if (version === deliverySaveVersion) {
				isSavingDelivery = false;
			}
		}
	}

	function handleToggleDelivery(methodId: string, nextEnabled: boolean) {
		const target = deliveryMethods.find((m) => m.id === methodId);
		if (!target) return;
		const next = deliveryMethods.map((m) =>
			m.id === methodId ? { ...m, enabled: nextEnabled } : m
		);
		void persistDeliveryMethods(
			next,
			nextEnabled ? 'Entrega activada' : 'Entrega desactivada',
			`"${target.name}" quedó ${nextEnabled ? 'activa' : 'inactiva'}.`
		);
	}

	async function handleAddDelivery() {
		const name = newDeliveryDraft.name.trim();
		if (!name) {
			toast.error('Nombre requerido', 'Ingresa un nombre para el método de entrega.');
			return;
		}
		const id = generateUniqueId(
			name,
			'delivery',
			new Set(deliveryMethods.map((m) => m.id))
		);
		const created: DeliveryMethod = {
			id,
			type: newDeliveryDraft.type,
			name: name.slice(0, 60),
			enabled: true,
			costMode: newDeliveryDraft.costMode,
			...(newDeliveryDraft.costMode === 'fixed'
				? { cost: parseFixedCost(newDeliveryDraft.costInput) }
				: {}),
			requiresAddress: newDeliveryDraft.requiresAddress,
			...(newDeliveryDraft.locationOrZone.trim()
				? { locationOrZone: newDeliveryDraft.locationOrZone.trim().slice(0, 200) }
				: {}),
			...(newDeliveryDraft.instructions.trim()
				? { instructions: newDeliveryDraft.instructions.trim().slice(0, 300) }
				: {})
		};
		const ok = await persistDeliveryMethods(
			[...deliveryMethods, created],
			'Método de entrega agregado',
			`Se creó "${created.name}".`
		);
		if (ok) {
			showAddDelivery = false;
			newDeliveryDraft = createEmptyDeliveryDraft('pickup');
		}
	}

	function openEditDelivery(method: DeliveryMethod) {
		if (editingDeliveryId === method.id) {
			editingDeliveryId = null;
			editingDeliveryDraft = null;
			return;
		}
		editingDeliveryId = method.id;
		editingDeliveryDraft = deliveryMethodToDraft(method);
	}

	async function handleSaveDeliveryEdit(methodId: string) {
		if (!editingDeliveryDraft) return;
		const name = editingDeliveryDraft.name.trim();
		if (!name) {
			toast.error('Nombre requerido', 'El nombre del método de entrega es obligatorio.');
			return;
		}
		const draft = editingDeliveryDraft;
		const next = deliveryMethods.map((m) => {
			if (m.id !== methodId) return m;
			return {
				id: m.id,
				type: draft.type,
				name: name.slice(0, 60),
				enabled: m.enabled,
				costMode: draft.costMode,
				...(draft.costMode === 'fixed' ? { cost: parseFixedCost(draft.costInput) } : {}),
				requiresAddress: draft.requiresAddress,
				...(draft.locationOrZone.trim()
					? { locationOrZone: draft.locationOrZone.trim().slice(0, 200) }
					: {}),
				...(draft.instructions.trim()
					? { instructions: draft.instructions.trim().slice(0, 300) }
					: {})
			};
		});
		const ok = await persistDeliveryMethods(
			next,
			'Entrega actualizada',
			`Se guardaron los cambios en "${name}".`
		);
		if (ok) {
			editingDeliveryId = null;
			editingDeliveryDraft = null;
		}
	}

	function handleDeleteDelivery(methodId: string) {
		const target = deliveryMethods.find((m) => m.id === methodId);
		if (editingDeliveryId === methodId) {
			editingDeliveryId = null;
			editingDeliveryDraft = null;
		}
		const next = deliveryMethods.filter((m) => m.id !== methodId);
		void persistDeliveryMethods(
			next,
			'Método eliminado',
			target ? `Se eliminó "${target.name}".` : 'Método de entrega eliminado.'
		);
	}

	function handleRestoreDefaultDeliveries() {
		void persistDeliveryMethods(
			DEFAULT_DELIVERY_METHODS.map((m) => ({ ...m })),
			'Opciones restauradas',
			'Se cargaron los métodos de entrega sugeridos.'
		);
	}

	const enabledDeliveriesCount = $derived(deliveryMethods.filter((m) => m.enabled).length);
</script>

<Card>
	<CardHeader class="p-4 sm:p-6 sm:pb-4">
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div class="flex items-start gap-3">
				<div
					class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"
				>
					<Truck class="size-5" />
				</div>
				<div class="space-y-0.5">
					<div class="flex flex-wrap items-center gap-2">
						<CardTitle class="text-base sm:text-xl">Métodos de entrega</CardTitle>
						<Badge variant="outline" class="font-mono text-[11px]">
							{enabledDeliveriesCount} {enabledDeliveriesCount === 1 ? 'activo' : 'activos'}
						</Badge>
					</div>
					<CardDescription class="text-xs sm:text-sm">
						Activá o desactivá las modalidades disponibles en tu tienda pública y para el bot de atención.
					</CardDescription>
				</div>
			</div>

			<Button
				type="button"
				variant={showAddDelivery ? 'outline' : 'default'}
				size="sm"
				class="h-10 sm:h-9 gap-1.5 cursor-pointer w-full sm:w-auto"
				onclick={() => {
					showAddDelivery = !showAddDelivery;
					if (showAddDelivery) {
						newDeliveryDraft = createEmptyDeliveryDraft('custom');
					}
				}}
			>
				{#if showAddDelivery}
					<X class="size-4" />
					<span>Cancelar</span>
				{:else}
					<Plus class="size-4" />
					<span>Agregar método</span>
				{/if}
			</Button>
		</div>
	</CardHeader>

	<CardContent class="p-4 pt-0 sm:p-6 sm:pt-0 space-y-4">
		{#if showAddDelivery}
			<DeliveryMethodForm
				mode="create"
				idPrefix="new-delivery"
				{currencySymbol}
				bind:draft={newDeliveryDraft}
				isSaving={isSavingDelivery}
				onCancel={() => (showAddDelivery = false)}
				onSubmit={handleAddDelivery}
			/>
		{/if}

		{#if deliveryMethods.length === 0}
			<div class="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center space-y-3">
				<p class="text-xs sm:text-sm text-muted-foreground">
					No tenés métodos de entrega configurados. Podés agregar uno arriba o restaurar las opciones sugeridas.
				</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={isSavingDelivery}
					class="h-10 sm:h-9 gap-1.5 cursor-pointer"
					onclick={handleRestoreDefaultDeliveries}
				>
					<RotateCcw class="size-3.5" />
					<span>Restaurar opciones sugeridas</span>
				</Button>
			</div>
		{:else}
			<div class="divide-y divide-border rounded-xl border border-border bg-background overflow-hidden">
				{#each deliveryMethods as method (method.id)}
					{@const typeMeta = DELIVERY_METHOD_TYPE_META[method.type]}
					{@const isExpanded = editingDeliveryId === method.id && editingDeliveryDraft !== null}
					<div class="transition-colors {method.enabled ? '' : 'bg-muted/20'}">
						<div class="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4">
							<div class="flex items-start gap-3 min-w-0 flex-1">
								<div class="pt-0.5 shrink-0">
									<Switch
										checked={method.enabled}
										onchange={(next) => handleToggleDelivery(method.id, next)}
										aria-label="Activar o desactivar {method.name}"
									/>
								</div>

								<div class="min-w-0 flex-1 space-y-1">
									<div class="flex flex-wrap items-center gap-1.5">
										<span
											class="text-sm font-semibold {method.enabled
												? 'text-foreground'
												: 'text-muted-foreground'}"
										>
											{method.name}
										</span>
										<Badge variant="outline" class="gap-1 text-[10px] font-medium">
											{#if method.type === 'pickup'}
												<Store class="size-2.5" />
											{:else if method.type === 'delivery'}
												<Truck class="size-2.5" />
											{:else}
												<Package class="size-2.5" />
											{/if}
											<span>{typeMeta.shortLabel}</span>
										</Badge>
										<Badge
											variant={method.costMode === 'free' ? 'secondary' : 'outline'}
											class="font-mono text-[10px]"
										>
											{formatDeliveryCostLabel(method, currencySymbol)}
										</Badge>
									</div>

									{#if method.locationOrZone}
										<p class="flex items-center gap-1 text-xs text-muted-foreground truncate">
											<MapPin class="size-3 shrink-0" />
											<span class="truncate">{method.locationOrZone}</span>
										</p>
									{:else if method.instructions}
										<p class="text-xs text-muted-foreground truncate">{method.instructions}</p>
									{:else if method.requiresAddress}
										<p class="text-[11px] text-muted-foreground">Solicita dirección de entrega</p>
									{/if}
								</div>
							</div>

							<div class="flex items-center gap-1.5 shrink-0">
								<Button
									type="button"
									variant="outline"
									size="sm"
									class="h-9 sm:h-8 px-2.5 text-xs gap-1 cursor-pointer"
									onclick={() => openEditDelivery(method)}
								>
									<span>{isExpanded ? 'Cerrar' : 'Configurar'}</span>
									{#if isExpanded}
										<ChevronUp class="size-3.5" />
									{:else}
										<ChevronDown class="size-3.5" />
									{/if}
								</Button>

								<HoldConfirmButton
									size="icon"
									variant="subtle"
									durationMs={1000}
									class="size-9 sm:size-8"
									title="Mantené presionado para eliminar método de entrega"
									aria-label="Eliminar {method.name}"
									onConfirm={() => handleDeleteDelivery(method.id)}
								>
									<Trash2 class="size-4 sm:size-3.5" />
								</HoldConfirmButton>
							</div>
						</div>

						{#if isExpanded && editingDeliveryDraft}
							<DeliveryMethodForm
								mode="edit"
								idPrefix="edit-delivery-{method.id}"
								{currencySymbol}
								bind:draft={editingDeliveryDraft}
								isSaving={isSavingDelivery}
								onCancel={() => {
									editingDeliveryId = null;
									editingDeliveryDraft = null;
								}}
								onSubmit={() => handleSaveDeliveryEdit(method.id)}
							/>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</CardContent>
</Card>
