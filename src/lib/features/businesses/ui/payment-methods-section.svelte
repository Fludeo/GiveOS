<script lang="ts">
	import Banknote from '@lucide/svelte/icons/banknote';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import ClipboardCheck from '@lucide/svelte/icons/clipboard-check';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Landmark from '@lucide/svelte/icons/landmark';
	import Link2 from '@lucide/svelte/icons/link-2';
	import Plus from '@lucide/svelte/icons/plus';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import Zap from '@lucide/svelte/icons/zap';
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
		DEFAULT_PAYMENT_METHODS,
		PAYMENT_METHOD_TYPE_META,
		formatBankDetailsSummary,
		resolvePaymentConfirmationMode,
		type PaymentMethod
	} from '../domain/commerce-methods.entity';
	import {
		buildBankDetailsFromDraft,
		createEmptyPaymentDraft,
		generateUniqueId,
		paymentMethodToDraft,
		putCommerceMethodsPayload,
		type PaymentDraft
	} from './commerce-methods-drafts';
	import PaymentMethodForm from './payment-method-form.svelte';

	let {
		businessId,
		paymentMethods = $bindable<PaymentMethod[]>([])
	}: {
		businessId: string;
		paymentMethods: PaymentMethod[];
	} = $props();

	let paymentSaveVersion = 0;
	let isSavingPayment = $state(false);
	let showAddPayment = $state(false);
	let newPaymentDraft = $state<PaymentDraft>(createEmptyPaymentDraft('bank_transfer'));
	let editingPaymentId = $state<string | null>(null);
	let editingPaymentDraft = $state<PaymentDraft | null>(null);

	let lastBusinessId = $state<string | null>(null);
	$effect(() => {
		if (businessId !== lastBusinessId) {
			lastBusinessId = businessId;
			showAddPayment = false;
			editingPaymentId = null;
			editingPaymentDraft = null;
		}
	});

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
			const result = await putCommerceMethodsPayload(
				{ businessId, paymentMethods: nextList },
				'No se pudieron guardar los métodos de pago.'
			);
			if (version === paymentSaveVersion) {
				if (result.paymentMethods) {
					paymentMethods = result.paymentMethods;
				}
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

	const enabledPaymentsCount = $derived(paymentMethods.filter((m) => m.enabled).length);
</script>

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
			<PaymentMethodForm
				mode="create"
				idPrefix="new-payment"
				bind:draft={newPaymentDraft}
				isSaving={isSavingPayment}
				onCancel={() => (showAddPayment = false)}
				onSubmit={handleAddPayment}
			/>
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
							<PaymentMethodForm
								mode="edit"
								idPrefix="edit-payment-{method.id}"
								bind:draft={editingPaymentDraft}
								isSaving={isSavingPayment}
								onCancel={() => {
									editingPaymentId = null;
									editingPaymentDraft = null;
								}}
								onSubmit={() => handleSavePaymentEdit(method.id)}
							/>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</CardContent>
</Card>
