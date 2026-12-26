<script lang="ts">
	import Truck from '@lucide/svelte/icons/truck';
	import Store from '@lucide/svelte/icons/store';
	import Package from '@lucide/svelte/icons/package';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Link2 from '@lucide/svelte/icons/link-2';
	import Banknote from '@lucide/svelte/icons/banknote';
	import Lock from '@lucide/svelte/icons/lock';
	import Zap from '@lucide/svelte/icons/zap';
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import MapPin from '@lucide/svelte/icons/map-pin';
	import Info from '@lucide/svelte/icons/info';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Switch } from '#lib/components/ui/switch';
	import { HoldConfirmButton } from '#lib/components/ui/hold-confirm-button';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import {
		DEFAULT_DELIVERY_METHODS,
		DEFAULT_PAYMENT_METHODS,
		DELIVERY_METHOD_COST_MODES,
		DELIVERY_METHOD_TYPES,
		DELIVERY_METHOD_TYPE_META,
		PAYMENT_CONFIRMATION_LABELS,
		PAYMENT_METHOD_TYPES,
		PAYMENT_METHOD_TYPE_META,
		formatBankDetailsSummary,
		formatDeliveryCostLabel,
		resolvePaymentConfirmationMode,
		slugifyMethodName,
		type BankTransferDetails,
		type DeliveryMethod,
		type DeliveryMethodCostMode,
		type DeliveryMethodType,
		type PaymentConfirmationMode,
		type PaymentMethod,
		type PaymentMethodType
	} from '../domain/commerce-methods.entity';

	interface DeliveryDraft {
		type: DeliveryMethodType;
		name: string;
		costMode: DeliveryMethodCostMode;
		costInput: string;
		requiresAddress: boolean;
		locationOrZone: string;
		instructions: string;
	}

	interface PaymentDraft {
		type: PaymentMethodType;
		name: string;
		confirmationMode: PaymentConfirmationMode;
		alias: string;
		cbuCvu: string;
		accountHolder: string;
		bankName: string;
		instructions: string;
	}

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

	let deliverySaveVersion = 0;
	let paymentSaveVersion = 0;
	let isSavingDelivery = $state(false);
	let isSavingPayment = $state(false);

	let showAddDelivery = $state(false);
	let newDeliveryDraft = $state<DeliveryDraft>(createEmptyDeliveryDraft('pickup'));
	let editingDeliveryId = $state<string | null>(null);
	let editingDeliveryDraft = $state<DeliveryDraft | null>(null);

	let showAddPayment = $state(false);
	let newPaymentDraft = $state<PaymentDraft>(createEmptyPaymentDraft('bank_transfer'));
	let editingPaymentId = $state<string | null>(null);
	let editingPaymentDraft = $state<PaymentDraft | null>(null);

	let lastBusinessId = $state<string | null>(null);
	$effect(() => {
		if (businessId !== lastBusinessId) {
			lastBusinessId = businessId;
			showAddDelivery = false;
			editingDeliveryId = null;
			editingDeliveryDraft = null;
			showAddPayment = false;
			editingPaymentId = null;
			editingPaymentDraft = null;
		}
	});

	function createEmptyDeliveryDraft(type: DeliveryMethodType): DeliveryDraft {
		const meta = DELIVERY_METHOD_TYPE_META[type];
		return {
			type,
			name: type === 'custom' ? '' : meta.label,
			costMode: meta.defaultCostMode,
			costInput: '',
			requiresAddress: meta.defaultRequiresAddress,
			locationOrZone: '',
			instructions: ''
		};
	}

	function deliveryMethodToDraft(method: DeliveryMethod): DeliveryDraft {
		return {
			type: method.type,
			name: method.name,
			costMode: method.costMode,
			costInput:
				method.costMode === 'fixed' && typeof method.cost === 'number'
					? String(method.cost)
					: '',
			requiresAddress: method.requiresAddress,
			locationOrZone: method.locationOrZone ?? '',
			instructions: method.instructions ?? ''
		};
	}

	function createEmptyPaymentDraft(type: PaymentMethodType): PaymentDraft {
		const meta = PAYMENT_METHOD_TYPE_META[type];
		return {
			type,
			name: type === 'custom' ? '' : meta.label,
			confirmationMode: meta.defaultConfirmationMode,
			alias: '',
			cbuCvu: '',
			accountHolder: '',
			bankName: '',
			instructions: ''
		};
	}

	function paymentMethodToDraft(method: PaymentMethod): PaymentDraft {
		return {
			type: method.type,
			name: method.name,
			confirmationMode: resolvePaymentConfirmationMode(method.type, method.confirmationMode),
			alias: method.bankDetails?.alias ?? '',
			cbuCvu: method.bankDetails?.cbuCvu ?? '',
			accountHolder: method.bankDetails?.accountHolder ?? '',
			bankName: method.bankDetails?.bankName ?? '',
			instructions: method.instructions ?? ''
		};
	}

	function applyDeliveryTypeChange(draft: DeliveryDraft, nextType: DeliveryMethodType, isNew: boolean) {
		const prevMeta = DELIVERY_METHOD_TYPE_META[draft.type];
		const nextMeta = DELIVERY_METHOD_TYPE_META[nextType];
		draft.type = nextType;
		draft.requiresAddress = nextMeta.defaultRequiresAddress;
		draft.costMode = nextMeta.defaultCostMode;
		if (isNew && (!draft.name.trim() || draft.name.trim() === prevMeta.label)) {
			draft.name = nextType === 'custom' ? '' : nextMeta.label;
		}
	}

	function applyPaymentTypeChange(draft: PaymentDraft, nextType: PaymentMethodType, isNew: boolean) {
		const prevMeta = PAYMENT_METHOD_TYPE_META[draft.type];
		const nextMeta = PAYMENT_METHOD_TYPE_META[nextType];
		draft.type = nextType;
		draft.confirmationMode = resolvePaymentConfirmationMode(nextType, draft.confirmationMode);
		if (isNew && (!draft.name.trim() || draft.name.trim() === prevMeta.label)) {
			draft.name = nextType === 'custom' ? '' : nextMeta.label;
		}
	}

	function buildBankDetailsFromDraft(draft: PaymentDraft): BankTransferDetails | undefined {
		if (draft.type !== 'bank_transfer') return undefined;
		const alias = draft.alias.trim();
		const cbuCvu = draft.cbuCvu.trim();
		const accountHolder = draft.accountHolder.trim();
		const bankName = draft.bankName.trim();
		if (!alias && !cbuCvu && !accountHolder && !bankName) return undefined;
		return {
			...(alias ? { alias } : {}),
			...(cbuCvu ? { cbuCvu } : {}),
			...(accountHolder ? { accountHolder } : {}),
			...(bankName ? { bankName } : {})
		};
	}

	function generateUniqueId(name: string, fallbackPrefix: string, existingIds: Set<string>): string {
		const base = slugifyMethodName(name) || `${fallbackPrefix}-${Date.now()}`;
		let candidate = base;
		let suffix = 2;
		while (existingIds.has(candidate)) {
			candidate = `${base}-${suffix++}`;
		}
		return candidate;
	}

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
			const res = await fetch('/api/businesses/commerce-methods', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, deliveryMethods: nextList })
			});
			const result = await res.json().catch(() => ({}));
			if (!res.ok || !result.success) {
				throw new Error(result.error || 'No se pudieron guardar los métodos de entrega.');
			}
			if (version === deliverySaveVersion) {
				deliveryMethods = result.deliveryMethods;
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

	async function persistPaymentMethods(
		nextList: PaymentMethod[],
		successTitle: string,
		successMessage: string,
		silent = false
	): Promise<boolean> {
		const previous = paymentMethods;
		paymentMethods = nextList;
		const version = ++paymentSaveVersion;
		isSavingPayment = true;
		try {
			const res = await fetch('/api/businesses/commerce-methods', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, paymentMethods: nextList })
			});
			const result = await res.json().catch(() => ({}));
			if (!res.ok || !result.success) {
				throw new Error(result.error || 'No se pudieron guardar los métodos de pago.');
			}
			if (version === paymentSaveVersion) {
				paymentMethods = result.paymentMethods;
				if (!silent) {
					toast.success(successTitle, successMessage);
				}
			}
			return true;
		} catch (err) {
			if (version === paymentSaveVersion) {
				paymentMethods = previous;
				toast.error(
					'Error al guardar pagos',
					err instanceof Error ? err.message : 'No se pudieron guardar los métodos de pago.'
				);
			}
			return false;
		} finally {
			if (version === paymentSaveVersion) {
				isSavingPayment = false;
			}
		}
	}

	function parseFixedCost(raw: string): number {
		const normalized = raw.replace(',', '.').trim();
		if (!normalized) return 0;
		const value = Number(normalized);
		return Number.isFinite(value) && value >= 0 ? Number(value.toFixed(2)) : 0;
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

	function handleTogglePayment(methodId: string, nextEnabled: boolean) {
		const target = paymentMethods.find((m) => m.id === methodId);
		if (!target) return;
		const next = paymentMethods.map((m) =>
			m.id === methodId ? { ...m, enabled: nextEnabled } : m
		);
		void persistPaymentMethods(
			next,
			nextEnabled ? 'Pago activado' : 'Pago desactivado',
			`"${target.name}" quedó ${nextEnabled ? 'activo' : 'inactivo'}.`
		);
	}

	async function handleAddPayment() {
		const name = newPaymentDraft.name.trim();
		if (!name) {
			toast.error('Nombre requerido', 'Ingresa un nombre para el método de pago.');
			return;
		}
		const id = generateUniqueId(
			name,
			'payment',
			new Set(paymentMethods.map((m) => m.id))
		);
		const bankDetails = buildBankDetailsFromDraft(newPaymentDraft);
		const created: PaymentMethod = {
			id,
			type: newPaymentDraft.type,
			name: name.slice(0, 60),
			enabled: true,
			confirmationMode: resolvePaymentConfirmationMode(
				newPaymentDraft.type,
				newPaymentDraft.confirmationMode
			),
			...(bankDetails ? { bankDetails } : {}),
			...(newPaymentDraft.instructions.trim()
				? { instructions: newPaymentDraft.instructions.trim().slice(0, 300) }
				: {})
		};
		const ok = await persistPaymentMethods(
			[...paymentMethods, created],
			'Método de pago agregado',
			`Se creó "${created.name}".`
		);
		if (ok) {
			showAddPayment = false;
			newPaymentDraft = createEmptyPaymentDraft('bank_transfer');
		}
	}

	function openEditPayment(method: PaymentMethod) {
		if (editingPaymentId === method.id) {
			editingPaymentId = null;
			editingPaymentDraft = null;
			return;
		}
		editingPaymentId = method.id;
		editingPaymentDraft = paymentMethodToDraft(method);
	}

	async function handleSavePaymentEdit(methodId: string) {
		if (!editingPaymentDraft) return;
		const name = editingPaymentDraft.name.trim();
		if (!name) {
			toast.error('Nombre requerido', 'El nombre del método de pago es obligatorio.');
			return;
		}
		const draft = editingPaymentDraft;
		const bankDetails = buildBankDetailsFromDraft(draft);
		const next = paymentMethods.map((m) => {
			if (m.id !== methodId) return m;
			return {
				id: m.id,
				type: draft.type,
				name: name.slice(0, 60),
				enabled: m.enabled,
				confirmationMode: resolvePaymentConfirmationMode(draft.type, draft.confirmationMode),
				...(bankDetails ? { bankDetails } : {}),
				...(draft.instructions.trim()
					? { instructions: draft.instructions.trim().slice(0, 300) }
					: {})
			};
		});
		const ok = await persistPaymentMethods(
			next,
			'Pago actualizado',
			`Se guardaron los cambios en "${name}".`
		);
		if (ok) {
			editingPaymentId = null;
			editingPaymentDraft = null;
		}
	}

	function handleDeletePayment(methodId: string) {
		const target = paymentMethods.find((m) => m.id === methodId);
		if (editingPaymentId === methodId) {
			editingPaymentId = null;
			editingPaymentDraft = null;
		}
		const next = paymentMethods.filter((m) => m.id !== methodId);
		void persistPaymentMethods(
			next,
			'Método eliminado',
			target ? `Se eliminó "${target.name}".` : 'Método de pago eliminado.'
		);
	}

	function handleRestoreDefaultPayments() {
		void persistPaymentMethods(
			DEFAULT_PAYMENT_METHODS.map((m) => ({ ...m })),
			'Opciones restauradas',
			'Se cargaron los métodos de pago sugeridos.'
		);
	}

	const enabledDeliveriesCount = $derived(deliveryMethods.filter((m) => m.enabled).length);
	const enabledPaymentsCount = $derived(paymentMethods.filter((m) => m.enabled).length);
</script>

<div class="space-y-6">
	<!-- SECCIÓN 1: MÉTODOS DE ENTREGA -->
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
				<div class="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-4">
					<div class="space-y-1.5">
						<Label class="text-xs font-semibold">Tipo de entrega</Label>
						<div class="flex flex-wrap gap-1.5">
							{#each DELIVERY_METHOD_TYPES as typeOption (typeOption)}
								<button
									type="button"
									onclick={() => applyDeliveryTypeChange(newDeliveryDraft, typeOption, true)}
									class="h-9 sm:h-8 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer {newDeliveryDraft.type ===
									typeOption
										? 'border-primary bg-primary text-primary-foreground shadow-2xs'
										: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
								>
									{DELIVERY_METHOD_TYPE_META[typeOption].label}
								</button>
							{/each}
						</div>
					</div>

					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="new-delivery-name">Nombre visible</Label>
							<Input
								id="new-delivery-name"
								bind:value={newDeliveryDraft.name}
								placeholder="Ej. Punto de encuentro Centro"
								class="h-10 sm:h-9 text-base sm:text-sm"
							/>
						</div>

						<div class="space-y-1.5">
							<Label>Costo</Label>
							<div class="grid grid-cols-3 gap-1 rounded-lg border border-input bg-background p-1">
								{#each DELIVERY_METHOD_COST_MODES as mode (mode)}
									<button
										type="button"
										onclick={() => (newDeliveryDraft.costMode = mode)}
										class="h-8 sm:h-7 rounded-md text-xs font-medium transition-colors cursor-pointer {newDeliveryDraft.costMode ===
										mode
											? 'bg-primary text-primary-foreground'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										{mode === 'free' ? 'Gratis' : mode === 'fixed' ? 'Fijo' : 'Coordinar'}
									</button>
								{/each}
							</div>
						</div>

						{#if newDeliveryDraft.costMode === 'fixed'}
							<div class="space-y-1.5">
								<Label for="new-delivery-cost">Monto fijo ({currencySymbol})</Label>
								<Input
									id="new-delivery-cost"
									type="number"
									min="0"
									step="0.01"
									inputmode="decimal"
									bind:value={newDeliveryDraft.costInput}
									placeholder="0"
									class="h-10 sm:h-9 font-mono text-base sm:text-sm"
								/>
							</div>
						{/if}

						<div class="space-y-1.5 {newDeliveryDraft.costMode === 'fixed' ? '' : 'sm:col-span-2'}">
							<Label for="new-delivery-location">
								{DELIVERY_METHOD_TYPE_META[newDeliveryDraft.type].locationLabel}
							</Label>
							<Input
								id="new-delivery-location"
								bind:value={newDeliveryDraft.locationOrZone}
								placeholder={DELIVERY_METHOD_TYPE_META[newDeliveryDraft.type].locationPlaceholder}
								class="h-10 sm:h-9 text-base sm:text-sm"
							/>
						</div>

						<div class="sm:col-span-2 flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2.5">
							<div class="space-y-0.5 pr-3">
								<p class="text-xs font-semibold text-foreground">Solicitar dirección al cliente</p>
								<p class="text-[11px] text-muted-foreground">
									Indica al bot y a la tienda si hace falta pedir calle, altura y piso.
								</p>
							</div>
							<Switch
								checked={newDeliveryDraft.requiresAddress}
								onchange={(checked) => (newDeliveryDraft.requiresAddress = checked)}
								aria-label="Solicitar dirección al cliente"
							/>
						</div>

						<div class="sm:col-span-2 space-y-1.5">
							<Label for="new-delivery-instructions">Instrucciones opcionales</Label>
							<textarea
								id="new-delivery-instructions"
								rows={2}
								bind:value={newDeliveryDraft.instructions}
								placeholder="Ej. Entregas de 14 a 19 hs. Avisar por WhatsApp al llegar."
								class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
							></textarea>
						</div>
					</div>

					<div class="flex flex-wrap justify-end gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-10 sm:h-9 cursor-pointer"
							onclick={() => (showAddDelivery = false)}
						>
							Cancelar
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={isSavingDelivery}
							class="h-10 sm:h-9 gap-1.5 cursor-pointer"
							onclick={handleAddDelivery}
						>
							{#if isSavingDelivery}
								<LoaderCircle class="size-4 animate-spin" />
							{:else}
								<Check class="size-4" />
							{/if}
							<span>Crear método</span>
						</Button>
					</div>
				</div>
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
								<div class="border-t border-border bg-muted/20 p-4 space-y-3.5">
									<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
										<div class="space-y-1.5">
											<Label for="edit-delivery-name-{method.id}">Nombre visible</Label>
											<Input
												id="edit-delivery-name-{method.id}"
												bind:value={editingDeliveryDraft.name}
												class="h-10 sm:h-9 text-base sm:text-sm"
											/>
										</div>

										<div class="space-y-1.5">
											<Label for="edit-delivery-type-{method.id}">Tipo</Label>
											<select
												id="edit-delivery-type-{method.id}"
												value={editingDeliveryDraft.type}
												onchange={(e) => {
													if (!editingDeliveryDraft) return;
													applyDeliveryTypeChange(
														editingDeliveryDraft,
														e.currentTarget.value as DeliveryMethodType,
														false
													);
												}}
												class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base sm:text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
											>
												{#each DELIVERY_METHOD_TYPES as typeOption (typeOption)}
													<option value={typeOption}>
														{DELIVERY_METHOD_TYPE_META[typeOption].label}
													</option>
												{/each}
											</select>
										</div>

										<div class="space-y-1.5">
											<Label>Costo</Label>
											<div class="grid grid-cols-3 gap-1 rounded-lg border border-input bg-background p-1">
												{#each DELIVERY_METHOD_COST_MODES as mode (mode)}
													<button
														type="button"
														onclick={() => {
															if (editingDeliveryDraft) editingDeliveryDraft.costMode = mode;
														}}
														class="h-8 sm:h-7 rounded-md text-xs font-medium transition-colors cursor-pointer {editingDeliveryDraft.costMode ===
														mode
															? 'bg-primary text-primary-foreground'
															: 'text-muted-foreground hover:text-foreground'}"
													>
														{mode === 'free' ? 'Gratis' : mode === 'fixed' ? 'Fijo' : 'Coordinar'}
													</button>
												{/each}
											</div>
										</div>

										{#if editingDeliveryDraft.costMode === 'fixed'}
											<div class="space-y-1.5">
												<Label for="edit-delivery-cost-{method.id}">
													Monto fijo ({currencySymbol})
												</Label>
												<Input
													id="edit-delivery-cost-{method.id}"
													type="number"
													min="0"
													step="0.01"
													inputmode="decimal"
													bind:value={editingDeliveryDraft.costInput}
													placeholder="0"
													class="h-10 sm:h-9 font-mono text-base sm:text-sm"
												/>
											</div>
										{/if}

										<div
											class="space-y-1.5 {editingDeliveryDraft.costMode === 'fixed'
												? 'sm:col-span-2'
												: ''}"
										>
											<Label for="edit-delivery-location-{method.id}">
												{DELIVERY_METHOD_TYPE_META[editingDeliveryDraft.type].locationLabel}
											</Label>
											<Input
												id="edit-delivery-location-{method.id}"
												bind:value={editingDeliveryDraft.locationOrZone}
												placeholder={DELIVERY_METHOD_TYPE_META[editingDeliveryDraft.type]
													.locationPlaceholder}
												class="h-10 sm:h-9 text-base sm:text-sm"
											/>
										</div>

										<div class="sm:col-span-2 flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2.5">
											<div class="space-y-0.5 pr-3">
												<p class="text-xs font-semibold text-foreground">
													Solicitar dirección al cliente
												</p>
												<p class="text-[11px] text-muted-foreground">
													Si está activo, se indicará al bot y al cliente que complete dirección de envío.
												</p>
											</div>
											<Switch
												checked={editingDeliveryDraft.requiresAddress}
												onchange={(checked) => {
													if (editingDeliveryDraft) {
														editingDeliveryDraft.requiresAddress = checked;
													}
												}}
												aria-label="Solicitar dirección al cliente"
											/>
										</div>

										<div class="sm:col-span-2 space-y-1.5">
											<Label for="edit-delivery-instructions-{method.id}">
												Instrucciones para el cliente / bot
											</Label>
											<textarea
												id="edit-delivery-instructions-{method.id}"
												rows={2}
												bind:value={editingDeliveryDraft.instructions}
												placeholder="Horarios de retiro, demora estimada, requisitos, etc."
												class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
											></textarea>
										</div>
									</div>

									<div class="flex flex-wrap justify-end gap-2">
										<Button
											type="button"
											variant="outline"
											size="sm"
											class="h-10 sm:h-9 cursor-pointer"
											onclick={() => {
												editingDeliveryId = null;
												editingDeliveryDraft = null;
											}}
										>
											Cancelar
										</Button>
										<Button
											type="button"
											size="sm"
											disabled={isSavingDelivery}
											class="h-10 sm:h-9 gap-1.5 cursor-pointer"
											onclick={() => handleSaveDeliveryEdit(method.id)}
										>
											{#if isSavingDelivery}
												<LoaderCircle class="size-4 animate-spin" />
											{:else}
												<Check class="size-4" />
											{/if}
											<span>Guardar cambios</span>
										</Button>
									</div>
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</CardContent>
	</Card>

	<!-- SECCIÓN 2: MÉTODOS DE PAGO -->
	<Card>
		<CardHeader class="p-4 sm:p-6 sm:pb-4">
			<div class="flex flex-wrap items-start justify-between gap-3">
				<div class="flex items-start gap-3">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary"
					>
						<CreditCard class="size-5" />
					</div>
					<div class="space-y-0.5">
						<div class="flex flex-wrap items-center gap-2">
							<CardTitle class="text-base sm:text-xl">Métodos de pago</CardTitle>
							<Badge variant="outline" class="font-mono text-[11px]">
								{enabledPaymentsCount} {enabledPaymentsCount === 1 ? 'activo' : 'activos'}
							</Badge>
						</div>
						<CardDescription class="text-xs sm:text-sm">
							Cada medio define automáticamente si requiere comprobación manual o si confirma el pedido de forma automática.
						</CardDescription>
					</div>
				</div>

				<Button
					type="button"
					variant={showAddPayment ? 'outline' : 'default'}
					size="sm"
					class="h-10 sm:h-9 gap-1.5 cursor-pointer w-full sm:w-auto"
					onclick={() => {
						showAddPayment = !showAddPayment;
						if (showAddPayment) {
							newPaymentDraft = createEmptyPaymentDraft('bank_transfer');
						}
					}}
				>
					{#if showAddPayment}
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
			{#if showAddPayment}
				{@const newPayMeta = PAYMENT_METHOD_TYPE_META[newPaymentDraft.type]}
				<div class="rounded-xl border border-secondary/30 bg-secondary/5 p-4 space-y-4">
					<div class="space-y-1.5">
						<Label class="text-xs font-semibold">Tipo de pago</Label>
						<div class="flex flex-wrap gap-1.5">
							{#each PAYMENT_METHOD_TYPES as typeOption (typeOption)}
								<button
									type="button"
									onclick={() => applyPaymentTypeChange(newPaymentDraft, typeOption, true)}
									class="h-9 sm:h-8 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer {newPaymentDraft.type ===
									typeOption
										? 'border-primary bg-primary text-primary-foreground shadow-2xs'
										: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
								>
									{PAYMENT_METHOD_TYPE_META[typeOption].shortLabel}
								</button>
							{/each}
						</div>
					</div>

					<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div class="space-y-1.5 sm:col-span-2">
							<Label for="new-payment-name">Nombre visible</Label>
							<Input
								id="new-payment-name"
								bind:value={newPaymentDraft.name}
								placeholder="Ej. Transferencia Galicia, Link Mercado Pago..."
								class="h-10 sm:h-9 text-base sm:text-sm"
							/>
						</div>

						<!-- Regla de confirmación -->
						<div class="sm:col-span-2 rounded-xl border border-border bg-background p-3.5 space-y-2">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<span class="text-xs font-semibold text-foreground">
									Confirmación de pedido
								</span>
								{#if newPayMeta.confirmationModeLocked}
									<span class="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
										<Lock class="size-2.5" />
										<span>Regla fija</span>
									</span>
								{/if}
							</div>

							{#if newPayMeta.confirmationModeLocked}
								<div class="flex items-start gap-2 rounded-lg px-3 py-2 text-xs {newPaymentDraft.confirmationMode ===
								'automatic'
									? 'bg-success/15 text-foreground'
									: 'bg-tertiary/25 text-tertiary-foreground dark:bg-tertiary/15 dark:text-tertiary'}">
									{#if newPaymentDraft.confirmationMode === 'automatic'}
										<Zap class="size-4 shrink-0 text-success mt-0.5" />
									{:else}
										<ClipboardCheck class="size-4 shrink-0 mt-0.5" />
									{/if}
									<div class="space-y-0.5">
										<p class="font-semibold">
											{PAYMENT_CONFIRMATION_LABELS[newPaymentDraft.confirmationMode]}
										</p>
										<p class="text-[11px] opacity-90">{newPayMeta.confirmationNote}</p>
									</div>
								</div>
							{:else}
								<div class="grid grid-cols-2 gap-1.5 rounded-lg border border-input bg-muted/20 p-1">
									<button
										type="button"
										onclick={() => (newPaymentDraft.confirmationMode = 'manual')}
										class="h-9 sm:h-8 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5 {newPaymentDraft.confirmationMode ===
										'manual'
											? 'bg-background text-foreground shadow-xs font-semibold'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										<ClipboardCheck class="size-3.5" />
										<span>Comprobación manual</span>
									</button>
									<button
										type="button"
										onclick={() => (newPaymentDraft.confirmationMode = 'automatic')}
										class="h-9 sm:h-8 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5 {newPaymentDraft.confirmationMode ===
										'automatic'
											? 'bg-background text-foreground shadow-xs font-semibold'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										<Zap class="size-3.5 text-success" />
										<span>Automática</span>
									</button>
								</div>
							{/if}
						</div>

						{#if newPaymentDraft.type === 'bank_transfer'}
							<div class="space-y-1.5">
								<Label for="new-pay-alias">Alias</Label>
								<Input
									id="new-pay-alias"
									bind:value={newPaymentDraft.alias}
									placeholder="Ej. minegocio.mp"
									class="h-10 sm:h-9 font-mono text-base sm:text-sm"
								/>
							</div>
							<div class="space-y-1.5">
								<Label for="new-pay-cbu">CBU / CVU</Label>
								<Input
									id="new-pay-cbu"
									bind:value={newPaymentDraft.cbuCvu}
									placeholder="22 dígitos"
									inputmode="numeric"
									class="h-10 sm:h-9 font-mono text-base sm:text-sm"
								/>
							</div>
							<div class="space-y-1.5">
								<Label for="new-pay-holder">Titular de la cuenta</Label>
								<Input
									id="new-pay-holder"
									bind:value={newPaymentDraft.accountHolder}
									placeholder="Nombre y apellido o razón social"
									class="h-10 sm:h-9 text-base sm:text-sm"
								/>
							</div>
							<div class="space-y-1.5">
								<Label for="new-pay-bank">Banco o billetera</Label>
								<Input
									id="new-pay-bank"
									bind:value={newPaymentDraft.bankName}
									placeholder="Ej. Mercado Pago, Galicia, Santander"
									class="h-10 sm:h-9 text-base sm:text-sm"
								/>
							</div>
						{:else if newPayMeta.futureFlowHint}
							<div class="sm:col-span-2 flex items-start gap-2 rounded-lg border border-dashed border-border bg-background/70 px-3 py-2.5 text-xs text-muted-foreground">
								<Info class="size-4 shrink-0 text-primary mt-0.5" />
								<span>{newPayMeta.futureFlowHint}</span>
							</div>
						{/if}

						<div class="sm:col-span-2 space-y-1.5">
							<Label for="new-payment-instructions">Instrucciones para el cliente / bot</Label>
							<textarea
								id="new-payment-instructions"
								rows={2}
								bind:value={newPaymentDraft.instructions}
								placeholder="Ej. Enviar comprobante por este chat indicando tu nombre."
								class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
							></textarea>
						</div>
					</div>

					<div class="flex flex-wrap justify-end gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-10 sm:h-9 cursor-pointer"
							onclick={() => (showAddPayment = false)}
						>
							Cancelar
						</Button>
						<Button
							type="button"
							size="sm"
							disabled={isSavingPayment}
							class="h-10 sm:h-9 gap-1.5 cursor-pointer"
							onclick={handleAddPayment}
						>
							{#if isSavingPayment}
								<LoaderCircle class="size-4 animate-spin" />
							{:else}
								<Check class="size-4" />
							{/if}
							<span>Crear método</span>
						</Button>
					</div>
				</div>
			{/if}

			{#if paymentMethods.length === 0}
				<div class="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center space-y-3">
					<p class="text-xs sm:text-sm text-muted-foreground">
						No tenés métodos de pago configurados. Podés crear uno arriba o restaurar las opciones sugeridas.
					</p>
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={isSavingPayment}
						class="h-10 sm:h-9 gap-1.5 cursor-pointer"
						onclick={handleRestoreDefaultPayments}
					>
						<RotateCcw class="size-3.5" />
						<span>Restaurar opciones sugeridas</span>
					</Button>
				</div>
			{:else}
				<div class="divide-y divide-border rounded-xl border border-border bg-background overflow-hidden">
					{#each paymentMethods as method (method.id)}
						{@const typeMeta = PAYMENT_METHOD_TYPE_META[method.type]}
						{@const bankSummary = formatBankDetailsSummary(method.bankDetails)}
						{@const isExpanded = editingPaymentId === method.id && editingPaymentDraft !== null}
						<div class="transition-colors {method.enabled ? '' : 'bg-muted/20'}">
							<div class="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4">
								<div class="flex items-start gap-3 min-w-0 flex-1">
									<div class="pt-0.5 shrink-0">
										<Switch
											checked={method.enabled}
											onchange={(next) => handleTogglePayment(method.id, next)}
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
												{#if method.type === 'bank_transfer'}
													<Landmark class="size-2.5" />
												{:else if method.type === 'payment_link'}
													<Link2 class="size-2.5" />
												{:else if method.type === 'mercadopago_checkout'}
													<Zap class="size-2.5" />
												{:else if method.type === 'cash'}
													<Banknote class="size-2.5" />
												{:else}
													<CreditCard class="size-2.5" />
												{/if}
												<span>{typeMeta.shortLabel}</span>
											</Badge>

											{#if method.confirmationMode === 'automatic'}
												<span class="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success">
													<Zap class="size-2.5" />
													<span>Confirmación automática</span>
												</span>
											{:else}
												<span class="inline-flex items-center gap-1 rounded-full bg-tertiary/25 px-2 py-0.5 text-[10px] font-semibold text-tertiary-foreground dark:bg-tertiary/15 dark:text-tertiary">
													<ClipboardCheck class="size-2.5" />
													<span>Comprobación manual</span>
												</span>
											{/if}
										</div>

										{#if method.type === 'bank_transfer'}
											{#if bankSummary}
												<p class="font-mono text-[11px] text-muted-foreground truncate">
													{bankSummary}
												</p>
											{:else}
												<p class="text-xs italic text-muted-foreground">
													Falta cargar Alias / CBU para mostrarle al cliente.
												</p>
											{/if}
										{:else if method.instructions}
											<p class="text-xs text-muted-foreground truncate">{method.instructions}</p>
										{:else if method.type === 'payment_link' || method.type === 'mercadopago_checkout'}
											<p class="text-[11px] text-muted-foreground">
												Confirmación automática de pedido · listo para conectar flujo.
											</p>
										{/if}
									</div>
								</div>

								<div class="flex items-center gap-1.5 shrink-0">
									<Button
										type="button"
										variant="outline"
										size="sm"
										class="h-9 sm:h-8 px-2.5 text-xs gap-1 cursor-pointer"
										onclick={() => openEditPayment(method)}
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
										title="Mantené presionado para eliminar método de pago"
										aria-label="Eliminar {method.name}"
										onConfirm={() => handleDeletePayment(method.id)}
									>
										<Trash2 class="size-4 sm:size-3.5" />
									</HoldConfirmButton>
								</div>
							</div>

							{#if isExpanded && editingPaymentDraft}
								{@const editPayMeta = PAYMENT_METHOD_TYPE_META[editingPaymentDraft.type]}
								<div class="border-t border-border bg-muted/20 p-4 space-y-3.5">
									<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
										<div class="space-y-1.5">
											<Label for="edit-payment-name-{method.id}">Nombre visible</Label>
											<Input
												id="edit-payment-name-{method.id}"
												bind:value={editingPaymentDraft.name}
												class="h-10 sm:h-9 text-base sm:text-sm"
											/>
										</div>

										<div class="space-y-1.5">
											<Label for="edit-payment-type-{method.id}">Tipo</Label>
											<select
												id="edit-payment-type-{method.id}"
												value={editingPaymentDraft.type}
												onchange={(e) => {
													if (!editingPaymentDraft) return;
													applyPaymentTypeChange(
														editingPaymentDraft,
														e.currentTarget.value as PaymentMethodType,
														false
													);
												}}
												class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base sm:text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
											>
												{#each PAYMENT_METHOD_TYPES as typeOption (typeOption)}
													<option value={typeOption}>
														{PAYMENT_METHOD_TYPE_META[typeOption].label}
													</option>
												{/each}
											</select>
										</div>

										<!-- Regla de confirmación -->
										<div class="sm:col-span-2 rounded-xl border border-border bg-background p-3.5 space-y-2">
											<div class="flex flex-wrap items-center justify-between gap-2">
												<span class="text-xs font-semibold text-foreground">
													Confirmación de pedido
												</span>
												{#if editPayMeta.confirmationModeLocked}
													<span class="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
														<Lock class="size-2.5" />
														<span>Regla fija</span>
													</span>
												{/if}
											</div>

											{#if editPayMeta.confirmationModeLocked}
												<div class="flex items-start gap-2 rounded-lg px-3 py-2 text-xs {editingPaymentDraft.confirmationMode ===
												'automatic'
													? 'bg-success/15 text-foreground'
													: 'bg-tertiary/25 text-tertiary-foreground dark:bg-tertiary/15 dark:text-tertiary'}">
													{#if editingPaymentDraft.confirmationMode === 'automatic'}
														<Zap class="size-4 shrink-0 text-success mt-0.5" />
													{:else}
														<ClipboardCheck class="size-4 shrink-0 mt-0.5" />
													{/if}
													<div class="space-y-0.5">
														<p class="font-semibold">
															{PAYMENT_CONFIRMATION_LABELS[editingPaymentDraft.confirmationMode]}
														</p>
														<p class="text-[11px] opacity-90">{editPayMeta.confirmationNote}</p>
													</div>
												</div>
											{:else}
												<div class="grid grid-cols-2 gap-1.5 rounded-lg border border-input bg-muted/20 p-1">
													<button
														type="button"
														onclick={() => {
															if (editingPaymentDraft) {
																editingPaymentDraft.confirmationMode = 'manual';
															}
														}}
														class="h-9 sm:h-8 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5 {editingPaymentDraft.confirmationMode ===
														'manual'
															? 'bg-background text-foreground shadow-xs font-semibold'
															: 'text-muted-foreground hover:text-foreground'}"
													>
														<ClipboardCheck class="size-3.5" />
														<span>Comprobación manual</span>
													</button>
													<button
														type="button"
														onclick={() => {
															if (editingPaymentDraft) {
																editingPaymentDraft.confirmationMode = 'automatic';
															}
														}}
														class="h-9 sm:h-8 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5 {editingPaymentDraft.confirmationMode ===
														'automatic'
															? 'bg-background text-foreground shadow-xs font-semibold'
															: 'text-muted-foreground hover:text-foreground'}"
													>
														<Zap class="size-3.5 text-success" />
														<span>Automática</span>
													</button>
												</div>
											{/if}
										</div>

										{#if editingPaymentDraft.type === 'bank_transfer'}
											<div class="space-y-1.5">
												<Label for="edit-pay-alias-{method.id}">Alias</Label>
												<Input
													id="edit-pay-alias-{method.id}"
													bind:value={editingPaymentDraft.alias}
													placeholder="Ej. minegocio.mp"
													class="h-10 sm:h-9 font-mono text-base sm:text-sm"
												/>
											</div>
											<div class="space-y-1.5">
												<Label for="edit-pay-cbu-{method.id}">CBU / CVU</Label>
												<Input
													id="edit-pay-cbu-{method.id}"
													bind:value={editingPaymentDraft.cbuCvu}
													placeholder="22 dígitos"
													inputmode="numeric"
													class="h-10 sm:h-9 font-mono text-base sm:text-sm"
												/>
											</div>
											<div class="space-y-1.5">
												<Label for="edit-pay-holder-{method.id}">Titular de la cuenta</Label>
												<Input
													id="edit-pay-holder-{method.id}"
													bind:value={editingPaymentDraft.accountHolder}
													placeholder="Nombre y apellido o razón social"
													class="h-10 sm:h-9 text-base sm:text-sm"
												/>
											</div>
											<div class="space-y-1.5">
												<Label for="edit-pay-bank-{method.id}">Banco o billetera</Label>
												<Input
													id="edit-pay-bank-{method.id}"
													bind:value={editingPaymentDraft.bankName}
													placeholder="Ej. Mercado Pago, Galicia, Santander"
													class="h-10 sm:h-9 text-base sm:text-sm"
												/>
											</div>
										{:else if editPayMeta.futureFlowHint}
											<div class="sm:col-span-2 flex items-start gap-2 rounded-lg border border-dashed border-border bg-background/70 px-3 py-2.5 text-xs text-muted-foreground">
												<Info class="size-4 shrink-0 text-primary mt-0.5" />
												<span>{editPayMeta.futureFlowHint}</span>
											</div>
										{/if}

										<div class="sm:col-span-2 space-y-1.5">
											<Label for="edit-payment-instructions-{method.id}">
												Instrucciones para el cliente / bot
											</Label>
											<textarea
												id="edit-payment-instructions-{method.id}"
												rows={2}
												bind:value={editingPaymentDraft.instructions}
												placeholder="Ej. Enviar comprobante por este chat indicando tu nombre."
												class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
											></textarea>
										</div>
									</div>

									<div class="flex flex-wrap justify-end gap-2">
										<Button
											type="button"
											variant="outline"
											size="sm"
											class="h-10 sm:h-9 cursor-pointer"
											onclick={() => {
												editingPaymentId = null;
												editingPaymentDraft = null;
											}}
										>
											Cancelar
										</Button>
										<Button
											type="button"
											size="sm"
											disabled={isSavingPayment}
											class="h-10 sm:h-9 gap-1.5 cursor-pointer"
											onclick={() => handleSavePaymentEdit(method.id)}
										>
											{#if isSavingPayment}
												<LoaderCircle class="size-4 animate-spin" />
											{:else}
												<Check class="size-4" />
											{/if}
											<span>Guardar cambios</span>
										</Button>
									</div>
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</CardContent>
	</Card>
</div>
