<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	import {
		AGENT_FLOW_TOOLS,
		AGENT_FLOW_TOOL_LABELS,
		hasUnpublishedFlowChanges,
		type AgentFlow,
		type AgentFlowState,
		type AgentFlowToolId
	} from '#lib/features/ai/domain/agent-flow.entity';
	import {
		normalizeBotResponseDelaySeconds,
		type BotToneLevel
	} from '#lib/features/ai/domain/bot-config.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import AgentTestDrawer from './_components/agent-test-drawer.svelte';
	import AgentFlowCanvas from './_components/agent-flow-canvas.svelte';
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import Bot from '@lucide/svelte/icons/bot';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Check from '@lucide/svelte/icons/check';
	import Star from '@lucide/svelte/icons/star';
	import Play from '@lucide/svelte/icons/play';
	import Copy from '@lucide/svelte/icons/copy';
	import Workflow from '@lucide/svelte/icons/workflow';
	import List from '@lucide/svelte/icons/list';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import X from '@lucide/svelte/icons/x';
	import Rocket from '@lucide/svelte/icons/rocket';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';

	let { data, form }: PageProps = $props();

	let activeTab = $state<'flows' | 'personality'>('flows');
	let flowViewMode = $state<'graph' | 'list'>('graph');
	let showFlowSettings = $state(false);
	let showTestDrawer = $state(false);
	let deletingFlow = $state<AgentFlow | null>(null);
	let isDeletingFlow = $state(false);

	$effect(() => {
		if (typeof window !== 'undefined') {
			try {
				const saved = localStorage.getItem('giveos-agent-flow-view-mode');
				if (saved === 'graph' || saved === 'list') {
					flowViewMode = saved;
				}
			} catch {}
		}
	});

	function setFlowViewMode(mode: 'graph' | 'list') {
		flowViewMode = mode;
		if (typeof window !== 'undefined') {
			try {
				localStorage.setItem('giveos-agent-flow-view-mode', mode);
			} catch {}
		}
	}

	// Estado de Personalidad del Agente
	// svelte-ignore state_referenced_locally
	let botEnabled = $state(Boolean(data.botSettings?.enabled));
	// svelte-ignore state_referenced_locally
	let toneLevel = $state<BotToneLevel>(
		data.botSettings?.toneLevel === 1 ||
			data.botSettings?.toneLevel === 2 ||
			data.botSettings?.toneLevel === 3 ||
			data.botSettings?.toneLevel === 4
			? data.botSettings.toneLevel
			: 2
	);
	// svelte-ignore state_referenced_locally
	let useEmojis = $state(data.botSettings?.useEmojis === true);
	// svelte-ignore state_referenced_locally
	let paymentInstructions = $state(data.botSettings?.paymentInstructions || '');
	// svelte-ignore state_referenced_locally
	let responseDelaySeconds = $state(
		normalizeBotResponseDelaySeconds(data.botSettings?.responseDelaySeconds)
	);
	// svelte-ignore state_referenced_locally
	let customRules = $state(data.botSettings?.customRules || '');
	let isSavingPersonality = $state(false);

	const TONE_LABELS: Record<BotToneLevel, string> = {
		1: 'Muy amigable y cercano',
		2: 'Amable y natural (recomendado)',
		3: 'Neutral y directo',
		4: 'Formal y profesional'
	};

	async function savePersonality() {
		if (isSavingPersonality) return;
		isSavingPersonality = true;
		try {
			const res = await fetch('/api/integrations/whatsapp/bot/settings', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId: data.activeBusiness.id,
					enabled: botEnabled,
					toneLevel,
					useEmojis,
					paymentInstructions,
					responseDelaySeconds,
					customRules
				})
			});
			const result = await res.json();
			if (!res.ok) {
				toast.error('Error', result.error || 'No se pudo guardar la personalidad del agente.');
				return;
			}
			toast.success('Personalidad guardada', 'Los ajustes del agente se actualizaron correctamente.');
		} catch {
			toast.error('Error de red', 'No se pudo conectar con el servidor.');
		} finally {
			isSavingPersonality = false;
		}
	}

	let selectedFlowId = $state<string | null>(null);
	let draftName = $state('');
	let draftDescription = $state('');
	let draftIsDefault = $state(false);
	let draftIsActive = $state(true);
	let draftInitialStateId = $state('');
	let draftStates = $state<AgentFlowState[]>([]);
	let isSaving = $state(false);

	let lastFormRef: unknown = null;
	$effect(() => {
		if (form && form !== lastFormRef) {
			lastFormRef = form;
			const f = form as Record<string, any>;
			if (f.createdId) {
				selectedFlowId = f.createdId;
			}
		}
	});

	const selectedFlow = $derived<AgentFlow | null>(
		(selectedFlowId ? data.flows.find((f) => f.id === selectedFlowId) : null) ??
			data.flows[0] ??
			null
	);

	const hasUnsavedFlowChanges = $derived.by(() => {
		if (!selectedFlow) return false;
		if (draftName !== selectedFlow.name) return true;
		if (draftDescription !== (selectedFlow.description ?? '')) return true;
		if (draftIsDefault !== selectedFlow.isDefault) return true;
		if (draftInitialStateId !== selectedFlow.initialStateId) return true;
		return JSON.stringify(draftStates) !== JSON.stringify(selectedFlow.states);
	});

	const hasSavedDraftPendingPublish = $derived(
		selectedFlow ? hasUnpublishedFlowChanges(selectedFlow) : false
	);
	const hasAnyUnpublishedChanges = $derived(hasUnsavedFlowChanges || hasSavedDraftPendingPublish);

	let submitMode = $state<'save' | 'publish'>('save');
	function submitFlowForm(mode: 'save' | 'publish') {
		submitMode = mode;
		const formEl = document.getElementById('save-flow-form') as HTMLFormElement | null;
		if (!formEl) return;
		formEl.action = mode === 'publish' ? '?/publishFlow' : '?/saveFlow';
		formEl.requestSubmit();
	}

	$effect.pre(() => {
		if (selectedFlow) {
			selectedFlowId = selectedFlow.id;
			draftName = selectedFlow.name;
			draftDescription = selectedFlow.description ?? '';
			draftIsDefault = selectedFlow.isDefault;
			draftIsActive = selectedFlow.isActive;
			draftInitialStateId = selectedFlow.initialStateId;
			draftStates = structuredClone($state.snapshot(selectedFlow.states));
		}
	});

	function addState() {
		const idx = draftStates.length + 1;
		const id = `state_${Date.now().toString(36)}`;
		const lastState = draftStates[draftStates.length - 1];
		const nextPos = lastState?.position
			? { x: lastState.position.x, y: lastState.position.y + 360 }
			: { x: 80, y: (idx - 1) * 360 + 40 };
		draftStates = [
			...draftStates,
			{
				id,
				name: `${idx}. Nuevo Paso`,
				objective: 'Define el objetivo que debe cumplir el agente en este estado.',
				enabled: true,
				catalogMode: 'all',
				allowedProductIds: [],
				allowedTools: ['get_catalog', 'get_business_info'],
				transitions: [],
				position: nextPos
			}
		];
		if (!draftInitialStateId) {
			draftInitialStateId = id;
		}
		return id;
	}

	function removeState(stateId: string) {
		if (draftStates.length <= 1) return;
		draftStates = draftStates
			.filter((s) => s.id !== stateId)
			.map((s) => ({
				...s,
				transitions: s.transitions.filter(
					(t) => !(t.targetType === 'state' && t.targetId === stateId)
				)
			}));
		if (draftInitialStateId === stateId && draftStates[0]) {
			draftInitialStateId = draftStates[0].id;
		}
	}

	function toggleStateTool(stateIdx: number, toolId: AgentFlowToolId) {
		const target = draftStates[stateIdx];
		if (!target) return;
		const exists = target.allowedTools.includes(toolId);
		target.allowedTools = exists
			? target.allowedTools.filter((t) => t !== toolId)
			: [...target.allowedTools, toolId];
	}

	function toggleStateProduct(stateIdx: number, productId: string) {
		const target = draftStates[stateIdx];
		if (!target) return;
		const exists = target.allowedProductIds.includes(productId);
		target.allowedProductIds = exists
			? target.allowedProductIds.filter((p) => p !== productId)
			: [...target.allowedProductIds, productId];
	}

	function addTransition(stateIdx: number) {
		const target = draftStates[stateIdx];
		if (!target) return;
		const otherState = draftStates.find((s) => s.id !== target.id) ?? draftStates[0];
		target.transitions = [
			...target.transitions,
			{
				id: `tr_${Date.now().toString(36)}_${target.transitions.length}`,
				when: 'Cuando se complete el objetivo de este paso.',
				targetType: 'state',
				targetId: otherState?.id ?? target.id
			}
		];
	}

	function removeTransition(stateIdx: number, trIdx: number) {
		const target = draftStates[stateIdx];
		if (!target) return;
		target.transitions = target.transitions.filter((_, i) => i !== trIdx);
	}

	function encodeTransitionTarget(targetType: 'state' | 'flow', targetId: string): string {
		return `${targetType}:${targetId}`;
	}

	function updateTransitionTarget(stateIdx: number, trIdx: number, encoded: string) {
		const target = draftStates[stateIdx]?.transitions[trIdx];
		if (!target) return;
		const sep = encoded.indexOf(':');
		if (sep <= 0) return;
		const tType = encoded.slice(0, sep) === 'flow' ? 'flow' : 'state';
		const tId = encoded.slice(sep + 1);
		target.targetType = tType;
		target.targetId = tId;
	}
</script>

<svelte:head>
	<title>Agentes y Flujos — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="messages"
	title="Agentes y Flujos"
	description="Configura máquinas de estados para controlar objetivos, catálogo, tools y saltos condicionales de tu bot"
>
	{#snippet headerActions()}
		<div class="flex items-center gap-2">
			<Button
				type="button"
				size="sm"
				variant="secondary"
				class="h-8 gap-1.5 text-xs font-semibold cursor-pointer"
				onclick={() => (showTestDrawer = true)}
			>
				<Play class="size-3.5" />
				<span>Probar Agente</span>
			</Button>
			<form method="POST" action="?/createFlow" use:enhance class="flex items-center gap-2">
				<input type="hidden" name="businessId" value={data.activeBusiness.id} />
				<input type="hidden" name="mode" value="blank" />
				<Button type="submit" size="sm" variant="outline" class="h-8 gap-1.5 text-xs cursor-pointer">
					<Plus class="size-3.5" />
					<span>Nuevo flujo</span>
				</Button>
			</form>
		</div>
	{/snippet}

	<!-- Pestañas: Flujos vs Personalidad del Agente + Toggle fijo Mapa/Lista -->
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="inline-flex items-center gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-2xs">
			<button
				type="button"
				onclick={() => (activeTab = 'flows')}
				class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer {activeTab === 'flows'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Bot class="size-3.5" />
				<span>Flujos</span>
			</button>
			<button
				type="button"
				onclick={() => (activeTab = 'personality')}
				class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer {activeTab === 'personality'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<SlidersHorizontal class="size-3.5" />
				<span>Personalidad del Agente</span>
			</button>
		</div>

		{#if activeTab === 'flows' && data.flows.length > 0}
			<div class="inline-flex items-center gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-2xs">
				<button
					type="button"
					onclick={() => setFlowViewMode('graph')}
					class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer {flowViewMode === 'graph'
						? 'bg-primary text-primary-foreground shadow-xs font-semibold'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<Workflow class="size-3.5" />
					<span>Mapa</span>
				</button>
				<button
					type="button"
					onclick={() => setFlowViewMode('list')}
					class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer {flowViewMode === 'list'
						? 'bg-primary text-primary-foreground shadow-xs font-semibold'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<List class="size-3.5" />
					<span>Lista</span>
				</button>
			</div>
		{/if}
	</div>

	{#if activeTab === 'personality'}
		<Card class="border-border shadow-xs max-w-3xl">
			<CardHeader class="p-5 pb-4 border-b border-border/60">
				<div class="flex flex-wrap items-center justify-between gap-3">
					<div class="space-y-0.5">
						<CardTitle class="text-base font-bold">Personalidad y Reglas del Agente</CardTitle>
						<CardDescription class="text-xs">
							Configura cómo habla el bot, si usa emojis, datos de seña/pago y tiempo de respuesta.
						</CardDescription>
					</div>
					<label class="inline-flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-3 py-1.5 text-xs font-semibold cursor-pointer">
						<input type="checkbox" bind:checked={botEnabled} class="size-4 accent-primary" />
						<span>{botEnabled ? 'Bot Encendido' : 'Bot Pausado'}</span>
					</label>
				</div>
			</CardHeader>
			<CardContent class="p-5 space-y-5 text-xs">
				<div class="space-y-2">
					<div class="flex items-center justify-between">
						<Label class="text-xs font-semibold">Tono de conversación</Label>
						<Badge variant="outline" class="text-[11px]">{TONE_LABELS[toneLevel]}</Badge>
					</div>
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
						{#each ([1, 2, 3, 4] as BotToneLevel[]) as lvl (lvl)}
							<button
								type="button"
								onclick={() => (toneLevel = lvl)}
								class="rounded-xl border px-3 py-2 text-left text-[11px] font-semibold transition-all cursor-pointer {toneLevel === lvl
									? 'border-primary bg-primary/10 text-primary ring-1 ring-primary/30'
									: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
							>
								{lvl}. {lvl === 1 ? 'Amigable' : lvl === 2 ? 'Natural' : lvl === 3 ? 'Neutral' : 'Formal'}
							</button>
						{/each}
					</div>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<label class="flex items-start gap-2.5 rounded-xl border border-border bg-muted/20 p-3.5 cursor-pointer">
						<input type="checkbox" bind:checked={useEmojis} class="mt-0.5 size-4 accent-primary" />
						<div class="space-y-0.5">
							<span class="block font-semibold text-foreground">Usar emojis e íconos</span>
							<span class="block text-[11px] text-muted-foreground">
								Permite emojis sutiles en las respuestas del bot.
							</span>
						</div>
					</label>

					<div class="space-y-1.5 rounded-xl border border-border bg-muted/20 p-3.5">
						<div class="flex items-center justify-between">
							<Label for="agent-delay" class="text-xs font-semibold">Tiempo de respuesta (seg)</Label>
							<span class="font-mono font-bold text-foreground">{responseDelaySeconds}s</span>
						</div>
						<input
							id="agent-delay"
							type="range"
							min="0"
							max="15"
							step="1"
							bind:value={responseDelaySeconds}
							class="w-full accent-primary cursor-pointer"
						/>
					</div>
				</div>

				<div class="space-y-1.5">
					<Label for="agent-payment" class="text-xs font-semibold">Datos de pago o seña (opcional)</Label>
					<Input
						id="agent-payment"
						bind:value={paymentInstructions}
						placeholder="Ej. Alias: mipasteleria.mp · Seña del 50%"
						class="h-9 text-xs"
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="agent-rules" class="text-xs font-semibold">Reglas globales adicionales (opcional)</Label>
					<textarea
						id="agent-rules"
						bind:value={customRules}
						rows="3"
						class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
						placeholder="Ej. Pedidos personalizados requieren 48 hs de anticipación."
					></textarea>
				</div>

				<div class="flex justify-end pt-2">
					<Button type="button" onclick={savePersonality} disabled={isSavingPersonality} class="gap-1.5 cursor-pointer">
						<Check class="size-4" />
						<span>{isSavingPersonality ? 'Guardando...' : 'Guardar Personalidad'}</span>
					</Button>
				</div>
			</CardContent>
		</Card>
	{:else if data.flows.length === 0}
		<Card class="border-border shadow-xs">
			<CardContent class="flex flex-col items-center justify-center py-14 text-center space-y-4">
				<div class="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
					<Bot class="size-7" />
				</div>
				<div class="max-w-md space-y-1.5">
					<h2 class="text-lg font-bold text-foreground">Crea tu primer flujo de agente</h2>
					<p class="text-xs text-muted-foreground leading-relaxed">
						Define paso a paso qué objetivo tiene el bot en cada etapa, qué productos puede ofrecer,
						qué herramientas usar y cuándo saltar a otro estado o flujo. Mientras no haya flujos activos,
						el bot sigue funcionando con su comportamiento estándar.
					</p>
				</div>
				<div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
					<form method="POST" action="?/createFlow" use:enhance>
						<input type="hidden" name="businessId" value={data.activeBusiness.id} />
						<input type="hidden" name="mode" value="template" />
						<Button type="submit" class="gap-1.5 cursor-pointer">
							<Sparkles class="size-4" />
							<span>Crear con Plantilla de Ventas</span>
						</Button>
					</form>
					<form method="POST" action="?/createFlow" use:enhance>
						<input type="hidden" name="businessId" value={data.activeBusiness.id} />
						<input type="hidden" name="mode" value="blank" />
						<Button type="submit" variant="outline" class="gap-1.5 cursor-pointer">
							<Plus class="size-4" />
							<span>Flujo en blanco</span>
						</Button>
					</form>
				</div>
			</CardContent>
		</Card>
	{:else}
		<div class={flowViewMode === 'graph' ? 'space-y-3' : 'grid grid-cols-1 gap-6 lg:grid-cols-12 items-start'}>
			{#if flowViewMode === 'graph' && selectedFlow}
				<!-- Barra superior compacta de 1 línea en modo Mapa (ancho completo) -->
				<div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 shadow-2xs">
					<div class="flex flex-wrap items-center gap-2 min-w-0">
						<select
							aria-label="Seleccionar flujo"
							value={selectedFlow.id}
							onchange={(e) => {
								selectedFlowId = e.currentTarget.value;
								showFlowSettings = false;
							}}
							class="h-8 min-w-[200px] max-w-[280px] rounded-lg border border-input bg-background px-2.5 text-xs font-bold text-foreground shadow-2xs"
						>
							{#each data.flows as flow (flow.id)}
								<option value={flow.id}>
									{flow.name}{flow.isDefault ? ' (Inicial)' : ''}
								</option>
							{/each}
						</select>

						<Button
							type="button"
							size="sm"
							variant={showFlowSettings ? 'secondary' : 'outline'}
							class="h-8 gap-1.5 px-2.5 text-xs cursor-pointer"
							onclick={() => (showFlowSettings = !showFlowSettings)}
						>
							<SlidersHorizontal class="size-3.5" />
							<span>Configurar</span>
						</Button>

						<form method="POST" action="?/duplicateFlow" use:enhance class="inline">
							<input type="hidden" name="businessId" value={data.activeBusiness.id} />
							<input type="hidden" name="flowId" value={selectedFlow.id} />
							<Button type="submit" size="sm" variant="outline" class="h-8 gap-1.5 px-2.5 text-xs cursor-pointer">
								<Copy class="size-3.5" />
								<span>Duplicar</span>
							</Button>
						</form>

						<form method="POST" action="?/createFlow" use:enhance class="inline">
							<input type="hidden" name="businessId" value={data.activeBusiness.id} />
							<input type="hidden" name="mode" value="template" />
							<Button type="submit" size="sm" variant="ghost" class="h-8 gap-1 px-2.5 text-xs cursor-pointer">
								<Sparkles class="size-3.5" />
								<span>+ Plantilla</span>
							</Button>
						</form>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						{#if hasAnyUnpublishedChanges}
							<Badge variant="outline" class="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
								Cambios sin publicar
							</Badge>
						{:else}
							<Badge variant="outline" class="text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
								Publicado
							</Badge>
						{/if}

						<Button
							type="button"
							size="sm"
							variant="outline"
							disabled={isSaving}
							class="h-8 gap-1.5 px-3 text-xs font-medium cursor-pointer"
							onclick={() => submitFlowForm('save')}
						>
							<Check class="size-3.5" />
							<span>{isSaving && submitMode === 'save' ? 'Guardando...' : 'Guardar borrador'}</span>
						</Button>

						<Button
							type="button"
							size="sm"
							disabled={isSaving}
							class="h-8 gap-1.5 px-3 text-xs font-semibold cursor-pointer"
							onclick={() => submitFlowForm('publish')}
						>
							<Rocket class="size-3.5" />
							<span>{isSaving && submitMode === 'publish' ? 'Publicando...' : 'Publicar'}</span>
						</Button>
					</div>
				</div>
			{:else}
				<!-- Lista de Flujos (solo en vista Lista) -->
				<div class="lg:col-span-4 space-y-3">
				<Card class="border-border shadow-xs">
					<CardHeader class="p-4 pb-3">
						<div class="flex items-center justify-between gap-2">
							<CardTitle class="text-sm font-bold">Flujos ({data.flows.length})</CardTitle>
							<form method="POST" action="?/createFlow" use:enhance>
								<input type="hidden" name="businessId" value={data.activeBusiness.id} />
								<input type="hidden" name="mode" value="template" />
								<Button type="submit" size="sm" variant="ghost" class="h-7 px-2 text-[11px] gap-1 cursor-pointer">
									<Sparkles class="size-3" />
									<span>+ Plantilla</span>
								</Button>
							</form>
						</div>
						<CardDescription class="text-[11px]">
							Selecciona un flujo para editar sus estados y transiciones.
						</CardDescription>
					</CardHeader>
					<CardContent class="p-3 pt-0 space-y-2">
						{#each data.flows as flow (flow.id)}
							{@const isSelected = selectedFlow?.id === flow.id}
							<div
								class="flex items-start gap-2 rounded-xl border p-3 transition-all {isSelected
									? 'border-primary bg-primary/8 ring-1 ring-primary/30'
									: 'border-border bg-card hover:bg-muted/40'}"
							>
								<button
									type="button"
									onclick={() => (selectedFlowId = flow.id)}
									class="min-w-0 flex-1 text-left cursor-pointer space-y-1.5"
								>
									<div class="flex items-center justify-between gap-2">
										<span class="font-bold text-xs text-foreground truncate">{flow.name}</span>
										<div class="flex items-center gap-1 shrink-0">
											{#if flow.isDefault}
												<Badge variant="outline" class="text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 gap-0.5 px-1.5 py-0">
													<Star class="size-2.5 fill-current" />
													Inicial
												</Badge>
											{/if}
										</div>
									</div>
									<p class="text-[11px] text-muted-foreground">
										{flow.states.length} {flow.states.length === 1 ? 'estado' : 'estados'}
									</p>
								</button>

								<form method="POST" action="?/duplicateFlow" use:enhance class="shrink-0">
									<input type="hidden" name="businessId" value={data.activeBusiness.id} />
									<input type="hidden" name="flowId" value={flow.id} />
									<Button
										type="submit"
										size="icon"
										variant="ghost"
										class="size-7 text-muted-foreground hover:text-foreground cursor-pointer"
										title="Duplicar flujo"
										aria-label="Duplicar flujo {flow.name}"
									>
										<Copy class="size-3.5" />
									</Button>
								</form>
							</div>
						{/each}
					</CardContent>
				</Card>
			</div>
			{/if}

			<!-- Editor del Flujo Seleccionado -->
			{#if selectedFlow}
				<div class={flowViewMode === 'graph' ? 'space-y-3' : 'lg:col-span-8 space-y-4'}>
					<form
						id="save-flow-form"
						method="POST"
						action="?/saveFlow"
						use:enhance={() => {
							isSaving = true;
							return async ({ update }) => {
								await update({ reset: false });
								isSaving = false;
							};
						}}
						class="space-y-4"
					>
						<input type="hidden" name="businessId" value={data.activeBusiness.id} />
						<input type="hidden" name="flowId" value={selectedFlow.id} />
						<input type="hidden" name="isDefault" value={draftIsDefault ? 'true' : 'false'} />
						<input type="hidden" name="isActive" value="true" />
						<input type="hidden" name="initialStateId" value={draftInitialStateId} />
						<input type="hidden" name="statesJson" value={JSON.stringify(draftStates)} />
						{#if flowViewMode === 'graph' && !showFlowSettings}
							<input type="hidden" name="name" value={draftName} />
							<input type="hidden" name="description" value={draftDescription} />
						{/if}

						<!-- Cabecera del Flujo (siempre visible en Lista; colapsable en Mapa) -->
						{#if flowViewMode === 'list' || showFlowSettings}
						<Card class="border-border shadow-xs">
							<CardHeader class="p-4 sm:p-5 pb-3 border-b border-border/60">
								<div class="flex flex-wrap items-center justify-between gap-3">
									<div class="flex items-center gap-2">
										<Bot class="size-5 text-primary" />
										<CardTitle class="text-base font-bold">Configuración del Flujo</CardTitle>
									</div>
									<div class="flex flex-wrap items-center gap-2">
										<label class="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/20 px-2.5 py-1 text-xs font-medium cursor-pointer">
											<input
												type="checkbox"
												bind:checked={draftIsDefault}
												class="size-3.5 accent-amber-500"
											/>
											<span>Flujo inicial</span>
										</label>
									</div>
								</div>
							</CardHeader>
							<CardContent class="p-4 sm:p-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
								<div class="space-y-1.5">
									<Label for="flow-name" class="text-xs font-semibold">Nombre del flujo</Label>
									<Input
										id="flow-name"
										name="name"
										bind:value={draftName}
										class="h-9 text-sm font-medium"
										required
									/>
								</div>
								<div class="space-y-1.5">
									<Label for="flow-initial-state" class="text-xs font-semibold">Estado inicial</Label>
									<select
										id="flow-initial-state"
										bind:value={draftInitialStateId}
										class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-2xs"
									>
										{#each draftStates as st (st.id)}
											<option value={st.id}>{st.name}</option>
										{/each}
									</select>
								</div>
								<div class="sm:col-span-2 space-y-1.5">
									<Label for="flow-desc" class="text-xs font-semibold">Descripción (opcional)</Label>
									<Input
										id="flow-desc"
										name="description"
										bind:value={draftDescription}
										placeholder="Ej. Flujo principal para pedidos estándar y consultas"
										class="h-9 text-xs"
									/>
								</div>
							</CardContent>
						</Card>
						{/if}

						{#if flowViewMode === 'list'}
							<!-- Estados del Flujo (barra solo en vista Lista) -->
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
									Estados de la Máquina ({draftStates.length})
								</h3>
								<Button type="button" size="sm" variant="outline" class="h-8 gap-1 text-xs cursor-pointer" onclick={addState}>
									<Plus class="size-3.5" />
									<span>Agregar Estado</span>
								</Button>
							</div>
						{/if}

						{#if flowViewMode === 'graph'}
							<AgentFlowCanvas
								flowId={selectedFlow.id}
								bind:states={draftStates}
								bind:initialStateId={draftInitialStateId}
								otherFlows={data.flows.filter((f) => f.id !== selectedFlow.id)}
								salesProducts={data.salesProducts}
								onAddState={addState}
								onRemoveState={removeState}
							/>
						{:else}
							<div class="space-y-4">
							{#each draftStates as state, stateIdx (state.id)}
								<Card class="border-border shadow-xs">
									<CardHeader class="p-4 pb-3 border-b border-border/60">
										<div class="flex flex-wrap items-center justify-between gap-2">
											<div class="flex items-center gap-2 flex-1 min-w-0">
												<Input
													bind:value={state.name}
													class="h-8 text-sm font-bold max-w-xs"
													placeholder="Nombre del estado"
												/>
												{#if draftInitialStateId === state.id}
													<Badge variant="outline" class="text-[10px] border-primary/40 bg-primary/10 text-primary shrink-0">
														Inicio
													</Badge>
												{/if}
											</div>
											<div class="flex items-center gap-2 shrink-0">
												{#if draftStates.length > 1}
													<Button
														type="button"
														size="icon"
														variant="ghost"
														class="size-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
														onclick={() => removeState(state.id)}
														title="Eliminar estado"
													>
														<Trash2 class="size-3.5" />
													</Button>
												{/if}
											</div>
										</div>
									</CardHeader>

									<CardContent class="p-4 space-y-4 text-xs">
										<!-- Objetivo -->
										<div class="space-y-1.5">
											<Label class="text-xs font-semibold">Objetivo del estado (instrucción para el agente)</Label>
											<textarea
												bind:value={state.objective}
												rows="2"
												class="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs shadow-2xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
												placeholder="Describe qué debe lograr o preguntar el bot en este paso..."
											></textarea>
										</div>

										<!-- Productos disponibles -->
										<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
											<div class="flex flex-wrap items-center justify-between gap-2">
												<span class="font-semibold text-foreground">Productos disponibles en este estado</span>
												<div class="inline-flex rounded-lg border border-border bg-background p-0.5 gap-0.5">
													{#each [
														{ id: 'all', label: 'Todos' },
														{ id: 'selected', label: 'Seleccionados' },
														{ id: 'none', label: 'Ninguno' }
													] as modeOpt (modeOpt.id)}
														<button
															type="button"
															onclick={() => (state.catalogMode = modeOpt.id as any)}
															class="rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {state.catalogMode === modeOpt.id
																? 'bg-primary text-primary-foreground'
																: 'text-muted-foreground hover:text-foreground'}"
														>
															{modeOpt.label}
														</button>
													{/each}
												</div>
											</div>

											{#if state.catalogMode === 'selected'}
												{#if data.salesProducts.length === 0}
													<p class="text-[11px] text-muted-foreground">
														No hay productos cargados en el catálogo.
													</p>
												{:else}
													<div class="flex flex-wrap gap-1.5 pt-1">
														{#each data.salesProducts as prod (prod.id)}
															{@const checked = state.allowedProductIds.includes(prod.id)}
															<button
																type="button"
																onclick={() => toggleStateProduct(stateIdx, prod.id)}
																class="rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer {checked
																	? 'border-primary bg-primary/10 text-primary font-semibold'
																	: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
															>
																{prod.name}
															</button>
														{/each}
													</div>
												{/if}
											{/if}
										</div>

										<!-- Tools habilitadas -->
										<div class="space-y-2">
											<span class="font-semibold text-foreground block">Herramientas (Tools) permitidas</span>
											<div class="flex flex-wrap gap-1.5">
												{#each AGENT_FLOW_TOOLS as toolId (toolId)}
													{@const checked = state.allowedTools.includes(toolId)}
													<button
														type="button"
														onclick={() => toggleStateTool(stateIdx, toolId)}
														class="rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer {checked
															? 'border-secondary bg-secondary/15 text-secondary font-semibold'
															: 'border-border bg-card text-muted-foreground hover:text-foreground'}"
													>
														{AGENT_FLOW_TOOL_LABELS[toolId]}
													</button>
												{/each}
											</div>
										</div>

										<!-- Transiciones -->
										<div class="space-y-2 rounded-xl border border-border bg-muted/15 p-3">
											<div class="flex items-center justify-between gap-2">
												<span class="font-semibold text-foreground">
													Transiciones ({state.transitions.length})
												</span>
												<Button
													type="button"
													size="sm"
													variant="ghost"
													class="h-7 px-2 text-[11px] gap-1 cursor-pointer"
													onclick={() => addTransition(stateIdx)}
												>
													<Plus class="size-3" />
													<span>Agregar regla</span>
												</Button>
											</div>

											{#if state.transitions.length === 0}
												<p class="text-[11px] text-muted-foreground">
													Sin transiciones salientes. El agente permanecerá en este estado.
												</p>
											{:else}
												<div class="space-y-2">
													{#each state.transitions as tr, trIdx (tr.id)}
														<div class="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-border bg-background p-2">
															<Input
																bind:value={tr.when}
																placeholder="Ej. Cuando el cliente pida una torta personalizada"
																class="h-8 text-xs flex-1"
															/>
															<div class="flex items-center gap-1.5 shrink-0">
																<ArrowRight class="size-3.5 text-muted-foreground shrink-0" />
																<select
																	value={encodeTransitionTarget(tr.targetType, tr.targetId)}
																	onchange={(e) =>
																		updateTransitionTarget(
																			stateIdx,
																			trIdx,
																			(e.currentTarget as HTMLSelectElement).value
																		)}
																	class="h-8 rounded-md border border-input bg-background px-2 text-xs max-w-[190px]"
																>
																	<optgroup label="Estados de este flujo">
																		{#each draftStates as st (st.id)}
																			<option value={encodeTransitionTarget('state', st.id)}>
																				{st.name}
																			</option>
																		{/each}
																	</optgroup>
																	{#if data.flows.some((f) => f.id !== selectedFlow.id)}
																		<optgroup label="Saltar a otro flujo">
																			{#each data.flows.filter((f) => f.id !== selectedFlow.id) as otherFlow (otherFlow.id)}
																				<option value={encodeTransitionTarget('flow', otherFlow.id)}>
																					Flujo: {otherFlow.name}
																				</option>
																			{/each}
																		</optgroup>
																	{/if}
																</select>
																<Button
																	type="button"
																	size="icon"
																	variant="ghost"
																	class="size-7 text-muted-foreground hover:text-destructive"
																	onclick={() => removeTransition(stateIdx, trIdx)}
																>
																	<Trash2 class="size-3.5" />
																</Button>
															</div>
														</div>
													{/each}
												</div>
											{/if}
										</div>
									</CardContent>
								</Card>
							{/each}
							</div>
						{/if}

						{#if flowViewMode === 'list'}
							<!-- Barra Guardar Borrador / Publicar -->
							<div class="flex flex-wrap items-center justify-between gap-3 pt-2">
								<div class="flex flex-wrap items-center gap-2">
									<Button
										type="button"
										variant="outline"
										disabled={isSaving}
										class="gap-1.5 cursor-pointer"
										onclick={() => submitFlowForm('save')}
									>
										<Check class="size-4" />
										<span>{isSaving && submitMode === 'save' ? 'Guardando...' : 'Guardar borrador'}</span>
									</Button>
									<Button
										type="button"
										disabled={isSaving}
										class="gap-1.5 cursor-pointer"
										onclick={() => submitFlowForm('publish')}
									>
										<Rocket class="size-4" />
										<span>{isSaving && submitMode === 'publish' ? 'Publicando...' : 'Publicar en vivo'}</span>
									</Button>
								</div>
								{#if hasAnyUnpublishedChanges}
									<Badge variant="outline" class="text-[11px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
										Cambios sin publicar
									</Badge>
								{:else}
									<Badge variant="outline" class="text-[11px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
										Publicado en vivo
									</Badge>
								{/if}
							</div>
						{/if}
					</form>

					{#if flowViewMode === 'list' || showFlowSettings}
					<div class="flex flex-wrap items-center justify-end gap-2">
						{#if hasSavedDraftPendingPublish}
							<form method="POST" action="?/discardDraft" use:enhance>
								<input type="hidden" name="businessId" value={data.activeBusiness.id} />
								<input type="hidden" name="flowId" value={selectedFlow.id} />
								<Button
									type="submit"
									variant="ghost"
									size="sm"
									class="text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer"
								>
									<RotateCcw class="size-3.5" />
									<span>Descartar borrador</span>
								</Button>
							</form>
						{/if}
						<form method="POST" action="?/duplicateFlow" use:enhance>
							<input type="hidden" name="businessId" value={data.activeBusiness.id} />
							<input type="hidden" name="flowId" value={selectedFlow.id} />
							<Button
								type="submit"
								variant="outline"
								size="sm"
								class="text-xs gap-1.5 cursor-pointer"
							>
								<Copy class="size-3.5" />
								<span>Duplicar flujo</span>
							</Button>
						</form>

						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="text-xs text-destructive hover:bg-destructive/10 hover:text-destructive gap-1.5 cursor-pointer"
							onclick={() => (deletingFlow = selectedFlow)}
						>
							<Trash2 class="size-3.5" />
							<span>Eliminar flujo</span>
						</Button>
					</div>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	{#if deletingFlow}
		{@const targetFlow = deletingFlow}
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			aria-labelledby="delete-flow-modal-title"
		>
			<div class="w-full max-w-full sm:max-w-md overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl">
				<div class="flex items-start justify-between gap-3 border-b border-border p-5">
					<div class="flex items-start gap-3">
						<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
							<AlertTriangle class="size-5" />
						</div>
						<div class="space-y-1">
							<h2 id="delete-flow-modal-title" class="text-base font-bold text-foreground">
								Eliminar flujo
							</h2>
							<p class="text-xs text-muted-foreground">
								Esta acción no se puede deshacer.
							</p>
						</div>
					</div>
					<Button
						type="button"
						size="icon"
						variant="ghost"
						class="size-8 text-muted-foreground hover:text-foreground"
						onclick={() => (deletingFlow = null)}
						disabled={isDeletingFlow}
					>
						<X class="size-4" />
					</Button>
				</div>

				<div class="p-5 space-y-2 text-sm text-foreground">
					<p>
						¿Seguro que deseas eliminar el flujo <strong class="font-bold">"{targetFlow.name}"</strong>?
					</p>
					<p class="text-xs text-muted-foreground">
						Se eliminarán sus {targetFlow.states.length} {targetFlow.states.length === 1 ? 'estado' : 'estados'} y todas sus transiciones configuradas.
					</p>
				</div>

				<div class="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 py-3.5">
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={() => (deletingFlow = null)}
						disabled={isDeletingFlow}
						class="cursor-pointer"
					>
						Cancelar
					</Button>
					<form
						method="POST"
						action="?/deleteFlow"
						use:enhance={() => {
							isDeletingFlow = true;
							return async ({ update }) => {
								await update();
								isDeletingFlow = false;
								deletingFlow = null;
								showFlowSettings = false;
							};
						}}
					>
						<input type="hidden" name="businessId" value={data.activeBusiness.id} />
						<input type="hidden" name="flowId" value={targetFlow.id} />
						<Button
							type="submit"
							variant="destructive"
							size="sm"
							disabled={isDeletingFlow}
							class="gap-1.5 cursor-pointer"
						>
							<Trash2 class="size-3.5" />
							<span>{isDeletingFlow ? 'Eliminando...' : 'Sí, eliminar flujo'}</span>
						</Button>
					</form>
				</div>
			</div>
		</div>
	{/if}

	<AgentTestDrawer
		bind:open={showTestDrawer}
		businessId={data.activeBusiness.id}
		defaultProvider={data.defaultAiProvider}
		flows={data.flows.map((f) => ({ id: f.id, name: f.name, isDefault: f.isDefault }))}
		initialFlowId={selectedFlow?.id ?? null}
		draftFlowOverride={selectedFlow
			? {
					id: selectedFlow.id,
					name: draftName,
					initialStateId: draftInitialStateId,
					states: draftStates
				}
			: null}
		hasUnsavedDraft={hasAnyUnpublishedChanges}
		onClose={() => (showTestDrawer = false)}
	/>
</AppShell>
