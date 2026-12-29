<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import { resolveDefaultFlow } from '#lib/features/ai/domain/agent-flow.entity';
	import {
		describeSalesTemplateConfig,
		type FlowTemplateId,
		type SalesCashConfirmationMode,
		type SalesDeliveryMode
	} from '#lib/features/ai/domain/agent-flow-templates';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import FlowCardsGrid from '../_components/flow-cards-grid.svelte';
	import AgentTestDrawer from '../_components/agent-test-drawer.svelte';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Bot from '@lucide/svelte/icons/bot';
	import DiagramFlowHorizontal from '#lib/components/icons/diagram-flow-horizontal.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Play from '@lucide/svelte/icons/play';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';

	let { data, form }: PageProps = $props();

	let searchQuery = $state('');
	let showTestDrawer = $state(false);
	let testingFlowId = $state<string | null>(null);
	let showNewFlowModal = $state(false);
	let newFlowTemplateId = $state<FlowTemplateId>('sales_orders');
	let newFlowName = $state('');
	let newFlowDescription = $state('');
	let isCreatingFlow = $state(false);

	let deliveryMode = $state<SalesDeliveryMode>('pickup_only');
	let enableTransferProof = $state(true);
	let enableCash = $state(false);
	let cashConfirmationMode = $state<SalesCashConfirmationMode>('automatic');
	let enablePaymentLink = $state(false);
	let enableHumanHandoff = $state(true);

	const hasAnyPayment = $derived(enableTransferProof || enableCash || enablePaymentLink);

	const templatePreview = $derived(
		describeSalesTemplateConfig({
			deliveryMode,
			enableTransferProof,
			enableCash,
			cashConfirmationMode,
			enablePaymentLink,
			enableHumanHandoff
		})
	);

	const businessSuffix = $derived.by(() => {
		const b = page.url.searchParams.get('business');
		return b ? `?business=${encodeURIComponent(b)}` : '';
	});

	const resolvedMainFlowId = $derived(resolveDefaultFlow(data.flows)?.id ?? null);

	const filteredFlows = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return data.flows;
		return data.flows.filter(
			(f) =>
				f.name.toLowerCase().includes(q) ||
				(f.description ?? '').toLowerCase().includes(q)
		);
	});

	function openNewFlowModal() {
		newFlowTemplateId = 'sales_orders';
		newFlowName = '';
		newFlowDescription = '';
		const defaults = data.defaultSalesConfig;
		deliveryMode = defaults.deliveryMode;
		enableTransferProof = defaults.enableTransferProof;
		enableCash = defaults.enableCash;
		cashConfirmationMode = defaults.cashConfirmationMode;
		enablePaymentLink = defaults.enablePaymentLink;
		enableHumanHandoff = defaults.enableHumanHandoff;
		showNewFlowModal = true;
	}

	function openTestFlow(flowId: string | null) {
		testingFlowId = flowId;
		showTestDrawer = true;
	}

	function openAiFlowBuilder() {
		showNewFlowModal = false;
		if (typeof window !== 'undefined') {
			window.dispatchEvent(
				new CustomEvent('giveos:open-assistant', {
					detail: {
						prompt:
							'Quiero crear un nuevo flujo para mi bot. Te cuento cómo atiendo a mis clientes: '
					}
				})
			);
		}
	}

	let lastFormRef: unknown = null;
	$effect(() => {
		if (form && form !== lastFormRef) {
			lastFormRef = form;
			const f = form as Record<string, any>;
			if (typeof f.error === 'string' && f.error) {
				toast.error('No se pudo completar', f.error);
			} else if (typeof f.message === 'string' && f.message) {
				toast.success('Listo', f.message);
			}
			if (typeof f.createdId === 'string' && f.createdId) {
				void goto(`/ai/flows/${encodeURIComponent(f.createdId)}${businessSuffix}`);
			}
		}
	});
</script>

<svelte:head>
	<title>Agentes y Flujos — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="ai"
	title="Agentes y Flujos"
	description="Elegí un flujo para editarlo en el canvas o creá uno desde una plantilla o con IA"
	fullBleed={false}
>
	{#snippet headerActions()}
		<div class="flex items-center gap-1.5 sm:gap-2">
			<Button
				type="button"
				size="sm"
				variant="secondary"
				class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
				onclick={() => openTestFlow(resolvedMainFlowId)}
			>
				<Play class="size-3.5" />
				<span class="hidden sm:inline">Probar Agente</span>
				<span class="sm:hidden">Probar</span>
			</Button>
			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-9 sm:h-8 gap-1.5 text-xs cursor-pointer"
				onclick={openAiFlowBuilder}
			>
				<Sparkles class="size-3.5 text-primary" />
				<span class="hidden sm:inline">Crear con IA</span>
			</Button>
			<Button
				type="button"
				size="sm"
				class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
				onclick={openNewFlowModal}
			>
				<Plus class="size-3.5" />
				<span class="hidden sm:inline">Nuevo flujo</span>
				<span class="sm:hidden">Nuevo</span>
			</Button>
		</div>
	{/snippet}

	<div class="space-y-4">
		<!-- Tabs internos: Flujos | Config del Bot -->
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5 w-full sm:w-auto">
				<a
					href={`/ai/flows${businessSuffix}`}
					class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors bg-background text-foreground shadow-2xs"
				>
					<DiagramFlowHorizontal class="size-3.5" />
					<span>Flujos ({data.flows.length})</span>
				</a>
				<a
					href={`/ai/config${businessSuffix}`}
					class="inline-flex h-9 sm:h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors text-muted-foreground hover:text-foreground"
				>
					<Bot class="size-3.5" />
					<span>Config del Bot</span>
				</a>
			</div>

			{#if data.flows.length > 4}
				<div class="relative w-full sm:w-64">
					<Search class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
					<Input
						bind:value={searchQuery}
						placeholder="Buscar flujo..."
						aria-label="Buscar flujo"
						class="h-9 sm:h-8 pl-8 pr-8 text-base sm:text-xs"
					/>
					{#if searchQuery}
						<button
							type="button"
							onclick={() => (searchQuery = '')}
							class="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
							aria-label="Limpiar búsqueda"
						>
							<X class="size-3.5" />
						</button>
					{/if}
				</div>
			{/if}
		</div>

		{#if data.flows.length === 0}
			<Card class="border-border shadow-xs">
				<CardContent class="flex flex-col items-center justify-center py-14 text-center space-y-4">
					<div class="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
						<Bot class="size-7" />
					</div>
					<div class="max-w-md space-y-1.5">
						<h2 class="text-lg font-bold text-foreground">Crea tu primer flujo de agente</h2>
						<p class="text-xs text-muted-foreground leading-relaxed">
							Elegí cómo trabajás, personalizá entregas y pagos, o describile al Asistente IA cómo atendés a tus clientes.
						</p>
					</div>
					<div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
						<Button type="button" class="gap-1.5 cursor-pointer" onclick={openNewFlowModal}>
							<Plus class="size-4" />
							<span>Configurar flujo</span>
						</Button>
						<Button type="button" variant="outline" class="gap-1.5 cursor-pointer" onclick={openAiFlowBuilder}>
							<Sparkles class="size-4 text-primary" />
							<span>Crear con IA</span>
						</Button>
					</div>
				</CardContent>
			</Card>
		{:else if filteredFlows.length === 0}
			<Card class="border-border shadow-2xs">
				<CardContent class="flex flex-col items-center justify-center py-10 text-center space-y-2">
					<p class="text-sm font-semibold text-foreground">No se encontraron flujos</p>
					<p class="text-xs text-muted-foreground">
						No hay flujos que coincidan con "{searchQuery.trim()}".
					</p>
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="mt-1 h-8 text-xs cursor-pointer"
						onclick={() => (searchQuery = '')}
					>
						Limpiar búsqueda
					</Button>
				</CardContent>
			</Card>
		{:else}
			<FlowCardsGrid
				flows={filteredFlows}
				allFlows={data.flows}
				{resolvedMainFlowId}
				businessId={data.activeBusiness.id}
				{businessSuffix}
				salesProducts={data.salesProducts}
				notificationTopics={data.notificationTopics}
				onTestFlow={openTestFlow}
			/>
		{/if}
	</div>

	<AgentTestDrawer
		bind:open={showTestDrawer}
		businessId={data.activeBusiness.id}
		defaultProvider={data.defaultAiProvider}
		flows={data.flows.map((f) => ({ id: f.id, name: f.name, isDefault: f.isDefault }))}
		initialFlowId={testingFlowId ?? resolvedMainFlowId}
		onClose={() => (showTestDrawer = false)}
	/>

	<ModalShell
		open={showNewFlowModal}
		onClose={() => (showNewFlowModal = false)}
		closeDisabled={isCreatingFlow}
		size="lg"
		ariaLabel="Nuevo flujo"
	>
		<div class="overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4">
			<div class="flex items-center justify-between gap-2">
				<div>
					<h2 class="text-base font-bold text-foreground">Nuevo flujo de ventas</h2>
					<p class="text-[11px] text-muted-foreground">
						Elegí cómo trabajás y generamos solo los estados necesarios (sin ramas desactivadas).
					</p>
				</div>
				<button
					type="button"
					onclick={() => (showNewFlowModal = false)}
					class="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</button>
			</div>

			<form
				method="POST"
				action="?/createFlow"
				use:enhance={() => {
					isCreatingFlow = true;
					return async ({ update }) => {
						await update();
						isCreatingFlow = false;
						showNewFlowModal = false;
					};
				}}
				class="space-y-4 text-xs"
			>
				<input type="hidden" name="businessId" value={data.activeBusiness.id} />
				<input type="hidden" name="templateId" value={newFlowTemplateId} />
				<input type="hidden" name="deliveryMode" value={deliveryMode} />
				<input type="hidden" name="enableTransferProof" value={String(enableTransferProof)} />
				<input type="hidden" name="enableCash" value={String(enableCash)} />
				<input type="hidden" name="cashConfirmationMode" value={cashConfirmationMode} />
				<input type="hidden" name="enablePaymentLink" value={String(enablePaymentLink)} />
				<input type="hidden" name="enableHumanHandoff" value={String(enableHumanHandoff)} />

				<!-- Modalidad de entrega -->
				<div class="space-y-1.5">
					<Label class="text-xs font-semibold">Modalidad de entrega</Label>
					<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
						<button
							type="button"
							onclick={() => (deliveryMode = 'pickup_only')}
							class="flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer {deliveryMode === 'pickup_only'
								? 'border-primary bg-primary/10 ring-1 ring-primary/30'
								: 'border-border bg-card hover:bg-muted/40'}"
						>
							<span class="text-xs font-bold text-foreground">Solo retiro</span>
							<span class="text-[10px] leading-snug text-muted-foreground">
								Takeaway, sin pedir dirección
							</span>
						</button>
						<button
							type="button"
							onclick={() => (deliveryMode = 'delivery_only')}
							class="flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer {deliveryMode === 'delivery_only'
								? 'border-primary bg-primary/10 ring-1 ring-primary/30'
								: 'border-border bg-card hover:bg-muted/40'}"
						>
							<span class="text-xs font-bold text-foreground">Solo envío</span>
							<span class="text-[10px] leading-snug text-muted-foreground">
								Delivery, pide dirección siempre
							</span>
						</button>
						<button
							type="button"
							onclick={() => (deliveryMode = 'both')}
							class="flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer {deliveryMode === 'both'
								? 'border-primary bg-primary/10 ring-1 ring-primary/30'
								: 'border-border bg-card hover:bg-muted/40'}"
						>
							<span class="text-xs font-bold text-foreground">Retiro y envío</span>
							<span class="text-[10px] leading-snug text-muted-foreground">
								Ofrece ambas opciones
							</span>
						</button>
					</div>
				</div>

				<!-- Formas de pago -->
				<div class="space-y-1.5">
					<div class="flex items-center justify-between gap-2">
						<Label class="text-xs font-semibold">Formas de pago</Label>
						{#if !hasAnyPayment}
							<span class="text-[10px] font-semibold text-destructive">
								Elegí al menos una forma de pago
							</span>
						{/if}
					</div>
					<div class="space-y-2">
						<label
							class="flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-colors {enableTransferProof
								? 'border-primary bg-primary/10 ring-1 ring-primary/30'
								: 'border-border bg-card hover:bg-muted/40'}"
						>
							<input
								type="checkbox"
								bind:checked={enableTransferProof}
								class="mt-0.5 size-3.5 rounded border-input accent-primary cursor-pointer"
							/>
							<div class="min-w-0">
								<div class="text-xs font-bold text-foreground">Transferencia / Comprobante</div>
								<div class="text-[10px] leading-snug text-muted-foreground">
									Detecta imagen de comprobante y pausa el bot para que verifiques el pago.
								</div>
							</div>
						</label>

						<div
							class="rounded-xl border p-2.5 transition-colors {enableCash
								? 'border-primary bg-primary/10 ring-1 ring-primary/30'
								: 'border-border bg-card hover:bg-muted/40'}"
						>
							<label class="flex items-start gap-2.5 cursor-pointer">
								<input
									type="checkbox"
									bind:checked={enableCash}
									class="mt-0.5 size-3.5 rounded border-input accent-primary cursor-pointer"
								/>
								<div class="min-w-0">
									<div class="text-xs font-bold text-foreground">Efectivo</div>
									<div class="text-[10px] leading-snug text-muted-foreground">
										Permite confirmar pedidos que se abonan al retirar o recibir.
									</div>
								</div>
							</label>
							{#if enableCash}
								<div class="mt-2 ml-6 flex flex-wrap items-center gap-1.5">
									<button
										type="button"
										onclick={() => (cashConfirmationMode = 'automatic')}
										class="rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors cursor-pointer {cashConfirmationMode === 'automatic'
											? 'border-primary bg-primary text-primary-foreground'
											: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
									>
										Confirmación directa
									</button>
									<button
										type="button"
										onclick={() => (cashConfirmationMode = 'manual')}
										class="rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors cursor-pointer {cashConfirmationMode === 'manual'
											? 'border-primary bg-primary text-primary-foreground'
											: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
									>
										Aprobar manualmente
									</button>
								</div>
							{/if}
						</div>

						<label
							class="flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-colors {enablePaymentLink
								? 'border-primary bg-primary/10 ring-1 ring-primary/30'
								: 'border-border bg-card hover:bg-muted/40'}"
						>
							<input
								type="checkbox"
								bind:checked={enablePaymentLink}
								class="mt-0.5 size-3.5 rounded border-input accent-primary cursor-pointer"
							/>
							<div class="min-w-0">
								<div class="text-xs font-bold text-foreground">Link de pago / Mercado Pago</div>
								<div class="text-[10px] leading-snug text-muted-foreground">
									Envía al pago online y espera acreditación para confirmar el pedido.
								</div>
							</div>
						</label>
					</div>
				</div>

				<!-- Opciones extra -->
				<label class="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 cursor-pointer">
					<input
						type="checkbox"
						bind:checked={enableHumanHandoff}
						class="size-3.5 rounded border-input accent-primary cursor-pointer"
					/>
					<span class="text-xs font-medium text-foreground">
						Incluir derivación a atención humana
					</span>
				</label>

				<!-- Resumen en vivo -->
				<div class="rounded-xl border border-border bg-muted/30 p-3 space-y-1.5">
					<div class="flex items-center justify-between gap-2">
						<span class="text-[11px] font-semibold text-foreground">Se generarán estos estados</span>
						<Badge variant="outline" class="text-[9px] px-1.5 py-0">
							{templatePreview.stateCount} pasos
						</Badge>
					</div>
					<div class="flex flex-wrap gap-1.5">
						{#each templatePreview.stepNames as stepName (stepName)}
							<Badge variant="secondary" class="text-[10px] font-medium px-2 py-0.5">
								{stepName}
							</Badge>
						{/each}
					</div>
				</div>

				<div class="space-y-1">
					<Label for="new-flow-name" class="text-xs font-semibold">Nombre del flujo</Label>
					<Input
						id="new-flow-name"
						name="name"
						bind:value={newFlowName}
						placeholder={templatePreview.defaultName}
						class="h-10 sm:h-9 text-base sm:text-xs"
					/>
				</div>

				<div class="space-y-1">
					<Label for="new-flow-desc" class="text-xs font-semibold">Descripción (opcional)</Label>
					<Input
						id="new-flow-desc"
						name="description"
						bind:value={newFlowDescription}
						placeholder={templatePreview.defaultDescription}
						class="h-10 sm:h-9 text-base sm:text-xs"
					/>
				</div>

				<div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
					<button
						type="button"
						onclick={openAiFlowBuilder}
						class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
					>
						<Sparkles class="size-3.5" />
						<span>¿Preferís describirlo? Generar con IA</span>
					</button>

					<div class="flex items-center gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							class="h-10 sm:h-8 text-xs cursor-pointer"
							onclick={() => (showNewFlowModal = false)}
						>
							Cancelar
						</Button>
						<Button
							type="submit"
							size="sm"
							disabled={isCreatingFlow || !hasAnyPayment}
							class="h-10 sm:h-8 text-xs font-semibold cursor-pointer"
						>
							{isCreatingFlow ? 'Creando...' : 'Crear flujo'}
						</Button>
					</div>
				</div>
			</form>
		</div>
	</ModalShell>
</AppShell>
