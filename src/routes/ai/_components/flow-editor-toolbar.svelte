<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { ActionMenu, type ActionMenuItem } from '#lib/components/ui/action-menu';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Check from '@lucide/svelte/icons/check';
	import Star from '@lucide/svelte/icons/star';
	import DiagramFlowHorizontal from '#lib/components/icons/diagram-flow-horizontal.svelte';
	import List from '@lucide/svelte/icons/list';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import Rocket from '@lucide/svelte/icons/rocket';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';

	let {
		flows,
		selectedFlowId,
		selectedFlowName,
		draftName,
		resolvedMainFlowId,
		draftIsDefault,
		showFlowSettings,
		flowViewMode,
		autoSaveStatus,
		hasAnyUnpublishedChanges,
		hasPublishedVersion,
		isSaving,
		isReverting,
		submitMode,
		onBackToFlows,
		onSwitchFlow,
		onMarkAsDefault,
		onToggleFlowSettings,
		onSetViewMode,
		onRetryAutoSave,
		onOpenRevertModal,
		onPublish
	}: {
		flows: Array<{ id: string; name: string }>;
		selectedFlowId: string;
		selectedFlowName: string;
		draftName: string;
		resolvedMainFlowId: string | null;
		draftIsDefault: boolean;
		showFlowSettings: boolean;
		flowViewMode: 'graph' | 'list';
		autoSaveStatus: 'idle' | 'saving' | 'saved' | 'error';
		hasAnyUnpublishedChanges: boolean;
		hasPublishedVersion: boolean;
		isSaving: boolean;
		isReverting: boolean;
		submitMode: 'save' | 'publish';
		onBackToFlows: () => void;
		onSwitchFlow: (flowId: string) => void;
		onMarkAsDefault: () => void;
		onToggleFlowSettings: () => void;
		onSetViewMode: (mode: 'graph' | 'list') => void;
		onRetryAutoSave: () => void;
		onOpenRevertModal: () => void;
		onPublish: () => void;
	} = $props();

	const mobileMenuItems = $derived<ActionMenuItem[]>([
		{
			label: draftIsDefault ? 'Es el flujo inicial' : 'Marcar como inicial',
			icon: Star,
			variant: draftIsDefault ? 'warning' : 'default',
			onclick: onMarkAsDefault
		},
		{
			label: 'Configuración del flujo',
			icon: SlidersHorizontal,
			onclick: onToggleFlowSettings
		},
		{
			label: 'Volver al publicado',
			icon: RotateCcw,
			hidden: !(hasPublishedVersion && hasAnyUnpublishedChanges),
			disabled: isSaving || isReverting,
			separatorBefore: true,
			onclick: onOpenRevertModal
		}
	]);
</script>

<div class="shrink-0 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-2.5 py-2 sm:py-1.5 shadow-2xs">
	<div class="flex flex-wrap items-center gap-1.5 min-w-0">
		<Button
			type="button"
			size="sm"
			variant="ghost"
			class="h-8 gap-1.5 px-2 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
			onclick={onBackToFlows}
		>
			<ArrowLeft class="size-3.5" />
			<span>Flujos</span>
		</Button>

		{#if flows.length > 1}
			<select
				aria-label="Cambiar de flujo"
				value={selectedFlowId}
				onchange={(e) => onSwitchFlow(e.currentTarget.value)}
				class="h-8 max-w-[200px] rounded-md border border-input bg-background px-2 text-base sm:text-xs font-semibold text-foreground shadow-2xs cursor-pointer"
			>
				{#each flows as f (f.id)}
					<option value={f.id}>
						{f.id === resolvedMainFlowId ? `★ ${f.name}` : f.name}
					</option>
				{/each}
			</select>
		{:else}
			<span class="truncate max-w-[200px] px-1 text-xs font-bold text-foreground">
				{draftName || selectedFlowName}
			</span>
		{/if}

		<Button
			type="button"
			size="sm"
			variant="outline"
			onclick={onMarkAsDefault}
			title={draftIsDefault
				? 'Este es el flujo principal (punto de entrada y reinicio). Para cambiarlo, marcá otro flujo como Inicial.'
				: 'Marcar este flujo como principal (inicio de conversaciones y reinicios)'}
			class="hidden md:inline-flex h-8 gap-1 px-2 text-xs cursor-pointer {draftIsDefault
				? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
				: 'text-muted-foreground'}"
		>
			<Star class="size-3.5 {draftIsDefault ? 'fill-current' : ''}" />
			<span>Inicial</span>
		</Button>

		<Button
			type="button"
			size="sm"
			variant={showFlowSettings ? 'secondary' : 'ghost'}
			class="hidden md:inline-flex h-8 gap-1 px-2 text-xs cursor-pointer"
			onclick={onToggleFlowSettings}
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
				onclick={() => onSetViewMode('list')}
				class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors cursor-pointer {flowViewMode === 'list'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<List class="size-3.5" />
				<span class="hidden sm:inline">Lista</span>
			</button>
			<button
				type="button"
				onclick={() => onSetViewMode('graph')}
				class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-semibold transition-colors cursor-pointer {flowViewMode === 'graph'
					? 'bg-background text-foreground shadow-2xs'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<DiagramFlowHorizontal class="size-3.5" />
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
				onclick={onRetryAutoSave}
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
				class="hidden md:inline-flex h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
				onclick={onOpenRevertModal}
				title="Descartar cambios del borrador y volver a la versión publicada"
			>
				<RotateCcw class="size-3.5" />
				<span>Volver al publicado</span>
			</Button>
		{/if}

		<ActionMenu
			items={mobileMenuItems}
			triggerVariant="outline"
			size="sm"
			label="Opciones del flujo"
			class="md:hidden size-8"
		/>

		<Button
			type="button"
			size="sm"
			disabled={isSaving || isReverting}
			class="h-8 gap-1.5 px-3 text-xs font-semibold cursor-pointer"
			onclick={onPublish}
		>
			<Rocket class="size-3.5" />
			<span>{isSaving && submitMode === 'publish' ? 'Publicando...' : 'Publicar'}</span>
		</Button>
	</div>
</div>
