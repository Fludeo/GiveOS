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
	import { toast } from '#lib/components/ui/toast';
	import Play from '@lucide/svelte/icons/play';
	import FlowEditorToolbar from '../../_components/flow-editor-toolbar.svelte';
	import {
		buildFlowDraftSnapshot,
		createNewFlowState,
		hasFlowDraftDiffFromPublished,
		postAutoSaveFlow,
		removeFlowStateAndReferences
	} from './flow-editor-helpers';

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
		buildFlowDraftSnapshot({
			name: draftName,
			description: draftDescription,
			isDefault: draftIsDefault,
			isActive: draftIsActive,
			initialStateId: draftInitialStateId,
			states: draftStates
		})
	);

	const hasUnsavedFlowChanges = $derived(
		Boolean(lastSavedSnapshot && currentDraftSnapshot !== lastSavedSnapshot)
	);

	const resolvedMainFlowId = $derived(resolveDefaultFlow(data.flows)?.id ?? null);

	const hasPublishedVersion = $derived(
		Boolean(selectedFlow.publishedStates && selectedFlow.publishedStates.length > 0)
	);

	const hasDraftDiffFromPublished = $derived(
		hasFlowDraftDiffFromPublished(
			hasPublishedVersion ? selectedFlow.publishedStates : selectedFlow.states,
			hasPublishedVersion ? selectedFlow.publishedInitialStateId : selectedFlow.initialStateId,
			selectedFlow.initialStateId,
			draftInitialStateId,
			draftStates
		)
	);

	const hasSavedDraftPendingPublish = $derived(hasUnpublishedFlowChanges(selectedFlow));
	const hasAnyUnpublishedChanges = $derived(hasDraftDiffFromPublished);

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
			lastSavedSnapshot = buildFlowDraftSnapshot({
				name: selectedFlow.name,
				description: selectedFlow.description ?? '',
				isDefault: selectedFlow.isDefault,
				isActive: selectedFlow.isActive,
				initialStateId: selectedFlow.initialStateId,
				states: $state.snapshot(selectedFlow.states)
			});
			autoSaveStatus = 'idle';
		}
	});

	async function performAutoSave(snapshotToSave: string) {
		const flowIdToSave = selectedFlow.id;
		const trimmedName = draftName.trim();
		if (!trimmedName || draftStates.length === 0) return;

		autoSaveStatus = 'saving';
		try {
			const ok = await postAutoSaveFlow({
				businessId: data.activeBusiness.id,
				flowId: flowIdToSave,
				name: trimmedName,
				description: draftDescription,
				isDefault: draftIsDefault,
				isActive: draftIsActive,
				initialStateId: draftInitialStateId,
				states: $state.snapshot(draftStates)
			});
			if (!ok) {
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
		const newState = createNewFlowState(draftStates);
		draftStates = [...draftStates, newState];
		if (!draftInitialStateId) {
			draftInitialStateId = newState.id;
		}
		return newState.id;
	}

	function removeState(stateId: string) {
		if (draftStates.length <= 1) return;
		draftStates = removeFlowStateAndReferences(draftStates, stateId);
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
		<FlowEditorToolbar
			flows={data.flows}
			selectedFlowId={selectedFlow.id}
			selectedFlowName={selectedFlow.name}
			{draftName}
			{resolvedMainFlowId}
			{draftIsDefault}
			{showFlowSettings}
			{flowViewMode}
			{autoSaveStatus}
			{hasAnyUnpublishedChanges}
			{hasPublishedVersion}
			{isSaving}
			{isReverting}
			{submitMode}
			onBackToFlows={() => void handleBackToFlows()}
			onSwitchFlow={(id) => void handleNavigateToOtherFlow(id)}
			onMarkAsDefault={() => {
				if (!draftIsDefault) draftIsDefault = true;
			}}
			onToggleFlowSettings={() => (showFlowSettings = !showFlowSettings)}
			onSetViewMode={setFlowViewMode}
			onRetryAutoSave={() => void performAutoSave(currentDraftSnapshot)}
			onOpenRevertModal={() => (showRevertModal = true)}
			onPublish={() => submitFlowForm('publish')}
		/>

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
