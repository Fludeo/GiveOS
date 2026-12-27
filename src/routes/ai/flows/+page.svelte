<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import { resolveDefaultFlow } from '#lib/features/ai/domain/agent-flow.entity';
	import {
		FLOW_TEMPLATES,
		type FlowTemplateId
	} from '#lib/features/ai/domain/agent-flow-templates';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import FlowCardsGrid from '../_components/flow-cards-grid.svelte';
	import AgentTestDrawer from '../_components/agent-test-drawer.svelte';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Bot from '@lucide/svelte/icons/bot';
	import Workflow from '@lucide/svelte/icons/workflow';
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
	let newFlowTemplateId = $state<FlowTemplateId>('blank');
	let newFlowName = $state('');
	let newFlowDescription = $state('');
	let isCreatingFlow = $state(false);

	const selectedTemplateMeta = $derived(
		FLOW_TEMPLATES.find((t) => t.id === newFlowTemplateId) ?? FLOW_TEMPLATES[0]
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
		newFlowTemplateId = 'blank';
		newFlowName = '';
		newFlowDescription = '';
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
					<Workflow class="size-3.5" />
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
							Elegí una plantilla lista para usar, arrancá desde cero o describile al Asistente IA cómo atendés a tus clientes.
						</p>
					</div>
					<div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
						<Button type="button" class="gap-1.5 cursor-pointer" onclick={openNewFlowModal}>
							<Plus class="size-4" />
							<span>Elegir plantilla</span>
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

	{#if showNewFlowModal}
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-label="Nuevo flujo"
			onclick={(e) => {
				if (e.target === e.currentTarget && !isCreatingFlow) showNewFlowModal = false;
			}}
		>
			<div class="w-full max-w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl space-y-4">
				<div class="flex items-center justify-between gap-2">
					<div>
						<h2 class="text-base font-bold text-foreground">Nuevo flujo</h2>
						<p class="text-[11px] text-muted-foreground">
							Elegí una plantilla para empezar en segundos (duplicar solo está en las tarjetas).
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
					class="space-y-3.5 text-xs"
				>
					<input type="hidden" name="businessId" value={data.activeBusiness.id} />
					<input type="hidden" name="templateId" value={newFlowTemplateId} />

					<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
						{#each FLOW_TEMPLATES as tpl (tpl.id)}
							{@const active = newFlowTemplateId === tpl.id}
							<button
								type="button"
								onclick={() => (newFlowTemplateId = tpl.id)}
								class="flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer {active
									? 'border-primary bg-primary/10 ring-1 ring-primary/30'
									: 'border-border bg-muted/20 hover:border-primary/40 hover:bg-muted/40'}"
							>
								<div class="flex w-full items-center justify-between gap-1.5">
									<span class="text-xs font-bold text-foreground">{tpl.label}</span>
									<Badge variant="outline" class="shrink-0 text-[9px] px-1.5 py-0">
										{tpl.stateCount} {tpl.stateCount === 1 ? 'paso' : 'pasos'}
									</Badge>
								</div>
								<p class="text-[11px] leading-snug text-muted-foreground">
									{tpl.description}
								</p>
							</button>
						{/each}
					</div>

					<div class="space-y-1">
						<Label for="new-flow-name" class="text-xs font-semibold">Nombre del flujo</Label>
						<Input
							id="new-flow-name"
							name="name"
							bind:value={newFlowName}
							placeholder={selectedTemplateMeta.defaultName}
							required
							class="h-10 sm:h-9 text-base sm:text-xs"
						/>
					</div>

					<div class="space-y-1">
						<Label for="new-flow-desc" class="text-xs font-semibold">Descripción (opcional)</Label>
						<Input
							id="new-flow-desc"
							name="description"
							bind:value={newFlowDescription}
							placeholder={selectedTemplateMeta.defaultDescription || 'Ej. Atención para pedidos por encargo y consultas'}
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
								disabled={isCreatingFlow}
								class="h-10 sm:h-8 text-xs font-semibold cursor-pointer"
							>
								{isCreatingFlow ? 'Creando...' : 'Crear flujo'}
							</Button>
						</div>
					</div>
				</form>
			</div>
		</div>
	{/if}
</AppShell>
