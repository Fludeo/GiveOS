<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageProps } from './$types';
	import {
		hasUnpublishedFlowChanges,
		resolveDefaultFlow,
		type AgentFlowState
	} from '#lib/features/ai/domain/agent-flow.entity';
	import { validateFlowGraph } from '#lib/features/ai/domain/agent-flow-validation';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import AgentTestDrawer from '../../_components/agent-test-drawer.svelte';
	import AgentFlowCanvas from '../../_components/agent-flow-canvas.svelte';
	import FlowListView from '../../_components/flow-list-view.svelte';
	import FlowSettingsPanel from '../../_components/flow-settings-panel.svelte';
	import FlowRevertModal from '../../_components/flow-revert-modal.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Check from '@lucide/svelte/icons/check';
	import Star from '@lucide/svelte/icons/star';
	import Play from '@lucide/svelte/icons/play';
	import Workflow from '@lucide/svelte/icons/workflow';
	import List from '@lucide/svelte/icons/list';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Rocket from '@lucide/svelte/icons/rocket';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';

	let { data, form }: PageProps = $props();

	let flowViewMode = $state<'graph' | 'list'>('graph');
	let showFlowSettings = $state(false);
	let showTestDrawer = $state(false);
	let testStartStateId = $state<string | null>(null);
	let isDeletingFlow = $state(false);
	// svelte-ignore state_referenced_locally
	let notificationTopics = $state<NotificationTopic[]>(data.notificationTopics ?? []);

	const businessSuffix = $derived.by(() => {
		const b = page.url.searchParams.get('business');
		return b ? `?business=${encodeURIComponent(b)}` : '';
	});

	$effect(() => {
		if (typeof window !== 'undefined') {
			try {
				const saved = localStorage.getItem('giveos-agent-flow-view-mode');
				if (saved === 'graph' || saved === 'list') {
					flowViewMode = saved;
					return;
				}
			} catch {}
			if (window.innerWidth < 768) {
				flowViewMode = 'list';
			}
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

	let draftName = $state('');
	let draftDescription = $state('');
	let draftIsDefault = $state(false);
	let draftIsActive = $state(true);
	let draftInitialStateId = $state('');
	let draftStates = $state<AgentFlowState[]>([]);
	let isSaving = $state(false);
	let autoSaveStatus = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let lastSavedSnapshot = $state('');
	let lastLoadedFlowId = $state<string | null>(null);
	let lastLoadedUpdatedAt = $state<string | null>(null);
	let showRevertModal = $state(false);
	let isReverting = $state(false);
	let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

	function buildDraftSnapshot(
		name: string,
		description: string,
		isDefault: boolean,
		isActive: boolean,
		initialStateId: string,
		states: AgentFlowState[]
	): string {
		return JSON.stringify({ name, description, isDefault, isActive, initialStateId, states });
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
		}
	});

	const selectedFlow = $derived(data.flow);

	const testStartStateName = $derived(
		testStartStateId
			? (draftStates.find((s) => s.id === testStartStateId)?.name ?? null)
			: null
	);

	const currentDraftSnapshot = $derived(
		buildDraftSnapshot(
			draftName,
			draftDescription,
			draftIsDefault,
			draftIsActive,
			draftInitialStateId,
			draftStates
		)
	);

	const hasUnsavedFlowChanges = $derived(
		Boolean(lastSavedSnapshot && currentDraftSnapshot !== lastSavedSnapshot)
	);

	const resolvedMainFlowId = $derived(resolveDefaultFlow(data.flows)?.id ?? null);

	const hasPublishedVersion = $derived(
		Boolean(selectedFlow.publishedStates && selectedFlow.publishedStates.length > 0)
	);

	const hasDraftDiffFromPublished = $derived.by(() => {
		if (!selectedFlow.publishedStates || selectedFlow.publishedStates.length === 0) {
			return false;
		}
		if (
			(selectedFlow.publishedInitialStateId || selectedFlow.initialStateId) !== draftInitialStateId
		) {
			return true;
		}
		return JSON.stringify(draftStates) !== JSON.stringify(selectedFlow.publishedStates);
	});

	const hasSavedDraftPendingPublish = $derived(hasUnpublishedFlowChanges(selectedFlow));
	const hasAnyUnpublishedChanges = $derived(
		hasUnsavedFlowChanges || hasDraftDiffFromPublished || hasSavedDraftPendingPublish
	);

	const draftGraphValidation = $derived(
		validateFlowGraph(draftStates, draftInitialStateId, {
			activeProductIds: new Set(
				data.salesProducts.filter((p: any) => p.isActive !== false).map((p: any) => p.id)
			),
			otherFlowIds: new Set(data.flows.filter((f) => f.id !== selectedFlow.id).map((f) => f.id))
		})
	);

	let submitMode = $state<'save' | 'publish'>('save');
	function submitFlowForm(mode: 'save' | 'publish') {
		if (mode === 'publish' && draftGraphValidation.errors.length > 0) {
			toast.error('El grafo tiene errores de coherencia', draftGraphValidation.errors[0]);
			return;
		}
		submitMode = mode;
		const formEl = document.getElementById('save-flow-form') as HTMLFormElement | null;
		if (!formEl) return;
		formEl.action = mode === 'publish' ? '?/publishFlow' : '?/saveFlow';
		formEl.requestSubmit();
	}

	$effect.pre(() => {
		const updatedKey = String(selectedFlow.updatedAt ?? '');
		if (selectedFlow.id !== lastLoadedFlowId || updatedKey !== lastLoadedUpdatedAt) {
			if (autoSaveTimer) {
				clearTimeout(autoSaveTimer);
				autoSaveTimer = null;
			}
			if (selectedFlow.id !== lastLoadedFlowId) {
				showFlowSettings = false;
				showRevertModal = false;
				testStartStateId = null;
			}
			lastLoadedFlowId = selectedFlow.id;
			lastLoadedUpdatedAt = updatedKey;
			draftName = selectedFlow.name;
			draftDescription = selectedFlow.description ?? '';
			draftIsDefault = selectedFlow.isDefault;
			draftIsActive = selectedFlow.isActive;
			draftInitialStateId = selectedFlow.initialStateId;
			draftStates = structuredClone($state.snapshot(selectedFlow.states));
			lastSavedSnapshot = buildDraftSnapshot(
				selectedFlow.name,
				selectedFlow.description ?? '',
				selectedFlow.isDefault,
				selectedFlow.isActive,
				selectedFlow.initialStateId,
				$state.snapshot(selectedFlow.states)
			);
			autoSaveStatus = 'idle';
		}
	});

	async function performAutoSave(snapshotToSave: string) {
		const flowIdToSave = selectedFlow.id;
		const trimmedName = draftName.trim();
		if (!trimmedName || draftStates.length === 0) return;

		autoSaveStatus = 'saving';
		try {
			const formData = new FormData();
			formData.set('businessId', data.activeBusiness.id);
			formData.set('flowId', flowIdToSave);
			formData.set('name', trimmedName);
			formData.set('description', draftDescription);
			formData.set('isDefault', draftIsDefault ? 'true' : 'false');
			formData.set('isActive', draftIsActive ? 'true' : 'false');
			formData.set('initialStateId', draftInitialStateId);
			formData.set('statesJson', JSON.stringify($state.snapshot(draftStates)));

			const res = await fetch('?/saveFlow', {
				method: 'POST',
				headers: { accept: 'application/json' },
				body: formData
			});
			if (!res.ok) {
				autoSaveStatus = 'error';
				return;
			}
			const payload = await res.json().catch(() => null);
			if (payload?.type === 'failure' || payload?.type === 'error') {
				autoSaveStatus = 'error';
				return;
			}
			if (selectedFlow.id === flowIdToSave) {
				const defaultChanged = draftIsDefault !== selectedFlow.isDefault;
				lastSavedSnapshot = snapshotToSave;
				autoSaveStatus = 'saved';
				if (defaultChanged) {
					void invalidateAll();
				}
			}
		} catch {
			if (selectedFlow.id === flowIdToSave) {
				autoSaveStatus = 'error';
			}
		}
	}

	async function flushPendingAutoSave() {
		if (autoSaveTimer) {
			clearTimeout(autoSaveTimer);
			autoSaveTimer = null;
		}
		if (hasUnsavedFlowChanges && !isSaving && !isReverting) {
			await performAutoSave(currentDraftSnapshot);
		}
	}

	async function handleBackToFlows() {
		await flushPendingAutoSave();
		await goto(`/ai/flows${businessSuffix}`);
	}

	async function handleNavigateToOtherFlow(flowId: string) {
		if (!flowId || flowId === selectedFlow.id) return;
		await flushPendingAutoSave();
		await goto(`/ai/flows/${encodeURIComponent(flowId)}${businessSuffix}`);
	}

	async function handleQuickFlowSwitch(event: Event & { currentTarget: HTMLSelectElement }) {
		await handleNavigateToOtherFlow(event.currentTarget.value);
	}

	function handleTestFromState(stateId: string) {
		testStartStateId = stateId;
		showTestDrawer = true;
	}

	$effect(() => {
		const snap = currentDraftSnapshot;
		const saved = lastSavedSnapshot;
		if (!saved || snap === saved || isSaving || isReverting) return;

		if (autoSaveTimer) clearTimeout(autoSaveTimer);
		autoSaveTimer = setTimeout(() => {
			autoSaveTimer = null;
			void performAutoSave(snap);
		}, 800);

		return () => {
			if (autoSaveTimer) {
				clearTimeout(autoSaveTimer);
				autoSaveTimer = null;
			}
		};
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
</script>

<svelte:head>
	<title>{draftName || selectedFlow.name} — Flujos — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="ai"
	title={draftName || selectedFlow.name}
	description={draftDescription || 'Editá estados, herramientas, acciones y transiciones de este flujo'}
	fullBleed={flowViewMode === 'graph'}
>
	{#snippet headerActions()}
		<div class="flex items-center gap-1.5 sm:gap-2">
			<Button
				type="button"
				size="sm"
				variant="secondary"
				class="h-9 sm:h-8 gap-1.5 text-xs font-semibold cursor-pointer"
				onclick={() => {
					testStartStateId = null;
					showTestDrawer = true;
				}}
			>
				<Play class="size-3.5" />
				<span class="hidden sm:inline">Probar Agente</span>
				<span class="sm:hidden">Probar</span>
			</Button>
		</div>
	{/snippet}

	<div class={flowViewMode === 'graph' ? 'flex flex-1 min-h-0 flex-col gap-2 p-2 sm:p-3 overflow-hidden' : 'space-y-3'}>
		<div class="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-2.5 py-2 sm:py-1.5 shadow-2xs">
			<div class="flex flex-wrap items-center gap-1.5 min-w-0">
				<Button
					type="button"
					size="sm"
					variant="ghost"
					class="h-8 gap-1.5 px-2 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => void handleBackToFlows()}
				>
					<ArrowLeft class="size-3.5" />
					<span>Flujos</span>
				</Button>

				{#if data.flows.length > 1}
					<select
						aria-label="Cambiar de flujo"
						value={selectedFlow.id}
						onchange={(e) => void handleQuickFlowSwitch(e)}
						class="h-8 max-w-[200px] rounded-md border border-input bg-background px-2 text-xs font-semibold text-foreground shadow-2xs cursor-pointer"
					>
						{#each data.flows as f (f.id)}
							<option value={f.id}>
								{f.id === resolvedMainFlowId ? `★ ${f.name}` : f.name}
							</option>
						{/each}
					</select>
				{:else}
					<span class="truncate max-w-[200px] px-1 text-xs font-bold text-foreground">
						{draftName || selectedFlow.name}
					</span>
				{/if}

				<Button
					type="button"
					size="sm"
					variant="outline"
					onclick={() => {
						if (!draftIsDefault) draftIsDefault = true;
					}}
					title={draftIsDefault
						? 'Este es el flujo principal (punto de entrada y reinicio). Para cambiarlo, marcá otro flujo como Inicial.'
						: 'Marcar este flujo como principal (inicio de conversaciones y reinicios)'}
					class="h-8 gap-1 px-2 text-xs cursor-pointer {draftIsDefault
						? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
						: 'text-muted-foreground'}"
				>
					<Star class="size-3.5 {draftIsDefault ? 'fill-current' : ''}" />
					<span class="hidden md:inline">Inicial</span>
				</Button>

				<Button
					type="button"
					size="sm"
					variant={showFlowSettings ? 'secondary' : 'ghost'}
					class="h-8 gap-1 px-2 text-xs cursor-pointer"
					onclick={() => (showFlowSettings = !showFlowSettings)}
					title="Configurar nombre, descripción o eliminar"
				>
					<SlidersHorizontal class="size-3.5" />
					<span class="hidden lg:inline">Config</span>
				</Button>
			</div>

			<div class="flex flex-wrap items-center gap-1.5">
				<div class="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/30 p-0.5">
					<button
						type="button"
						onclick={() => setFlowViewMode('list')}
						class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors cursor-pointer {flowViewMode === 'list'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<List class="size-3.5" />
						<span class="hidden sm:inline">Lista</span>
					</button>
					<button
						type="button"
						onclick={() => setFlowViewMode('graph')}
						class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors cursor-pointer {flowViewMode === 'graph'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						<Workflow class="size-3.5" />
						<span class="hidden sm:inline">Mapa</span>
					</button>
				</div>

				{#if autoSaveStatus === 'saving'}
					<span class="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-muted-foreground">
						<Loader2 class="size-3 animate-spin" />
						<span>Guardando...</span>
					</span>
				{:else if autoSaveStatus === 'saved'}
					<span class="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
						<Check class="size-3" />
						<span>Guardado</span>
					</span>
				{:else if autoSaveStatus === 'error'}
					<button
						type="button"
						onclick={() => void performAutoSave(currentDraftSnapshot)}
						class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10 cursor-pointer"
						title="Error al guardar borrador. Clic para reintentar."
					>
						<AlertTriangle class="size-3" />
						<span>Error al guardar</span>
					</button>
				{/if}

				{#if hasAnyUnpublishedChanges}
					<Badge variant="outline" class="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
						Sin publicar
					</Badge>
				{:else}
					<Badge variant="outline" class="text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
						Publicado
					</Badge>
				{/if}

				{#if hasPublishedVersion && hasAnyUnpublishedChanges}
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={isSaving || isReverting}
						class="h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
						onclick={() => (showRevertModal = true)}
						title="Descartar cambios del borrador y volver a la versión publicada"
					>
						<RotateCcw class="size-3.5" />
						<span class="hidden sm:inline">Volver al publicado</span>
					</Button>
				{/if}

				<Button
					type="button"
					size="sm"
					disabled={isSaving || isReverting}
					class="h-8 gap-1.5 px-3 text-xs font-semibold cursor-pointer"
					onclick={() => submitFlowForm('publish')}
				>
					<Rocket class="size-3.5" />
					<span>{isSaving && submitMode === 'publish' ? 'Publicando...' : 'Publicar'}</span>
				</Button>
			</div>
		</div>

		<div class="flex flex-1 min-h-0 flex-col gap-2">
			{#if showFlowSettings}
				<FlowSettingsPanel
					businessId={data.activeBusiness.id}
					flowId={selectedFlow.id}
					bind:draftName
					bind:draftDescription
					bind:draftIsDefault
					bind:draftInitialStateId
					{draftStates}
					{hasSavedDraftPendingPublish}
					bind:isDeletingFlow
					onClose={() => (showFlowSettings = false)}
					onDeleted={() => goto(`/ai/flows${businessSuffix}`)}
				/>
			{/if}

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
				class="flex flex-1 min-h-0 flex-col gap-2"
			>
				<input type="hidden" name="businessId" value={data.activeBusiness.id} />
				<input type="hidden" name="flowId" value={selectedFlow.id} />
				<input type="hidden" name="name" value={draftName} />
				<input type="hidden" name="description" value={draftDescription} />
				<input type="hidden" name="isDefault" value={draftIsDefault ? 'true' : 'false'} />
				<input type="hidden" name="isActive" value="true" />
				<input type="hidden" name="initialStateId" value={draftInitialStateId} />
				<input type="hidden" name="statesJson" value={JSON.stringify(draftStates)} />

				{#if flowViewMode === 'graph'}
					{#key selectedFlow.id}
						<AgentFlowCanvas
							flowId={selectedFlow.id}
							businessId={data.activeBusiness.id}
							bind:states={draftStates}
							bind:initialStateId={draftInitialStateId}
							otherFlows={data.flows.filter((f) => f.id !== selectedFlow.id)}
							salesProducts={data.salesProducts}
							{notificationTopics}
							initialSelectedStateId={page.url.searchParams.get('state')}
							onTopicCreated={(created) => {
								notificationTopics = [...notificationTopics, created];
							}}
							onAddState={addState}
							onRemoveState={removeState}
							onTestFromState={handleTestFromState}
							onNavigateToFlow={(flowId) => void handleNavigateToOtherFlow(flowId)}
						/>
					{/key}
				{:else}
					<FlowListView
						flowId={selectedFlow.id}
						businessId={data.activeBusiness.id}
						bind:states={draftStates}
						bind:initialStateId={draftInitialStateId}
						otherFlows={data.flows.filter((f) => f.id !== selectedFlow.id)}
						salesProducts={data.salesProducts}
						{notificationTopics}
						onTopicCreated={(created) => {
							notificationTopics = [...notificationTopics, created];
						}}
						onAddState={addState}
						onRemoveState={removeState}
						onTestFromState={handleTestFromState}
					/>
				{/if}
			</form>
		</div>
	</div>

	<AgentTestDrawer
		bind:open={showTestDrawer}
		businessId={data.activeBusiness.id}
		defaultProvider={data.defaultAiProvider}
		flows={data.flows.map((f) => ({ id: f.id, name: f.name, isDefault: f.isDefault }))}
		initialFlowId={selectedFlow.id}
		initialStateId={testStartStateId}
		initialStateName={testStartStateName}
		draftFlowOverride={{
			id: selectedFlow.id,
			name: draftName,
			initialStateId: draftInitialStateId,
			states: draftStates
		}}
		hasUnsavedDraft={hasAnyUnpublishedChanges}
		onClose={() => (showTestDrawer = false)}
	/>

	<FlowRevertModal
		open={showRevertModal}
		businessId={data.activeBusiness.id}
		flowId={selectedFlow.id}
		flowName={selectedFlow.name}
		bind:isReverting
		onBeforeSubmit={() => {
			if (autoSaveTimer) {
				clearTimeout(autoSaveTimer);
				autoSaveTimer = null;
			}
		}}
		onClose={() => (showRevertModal = false)}
	/>
</AppShell>
