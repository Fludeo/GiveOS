<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import Layers from '@lucide/svelte/icons/layers';

	let {
		isDev,
		selectedAiProvider,
		hasDraft,
		draftCount,
		showDraftPanel,
		showVoiceSettings,
		isFullscreen,
		onSelectAiProvider,
		onToggleDraftPanel,
		onToggleVoiceSettings,
		onToggleFullscreen,
		onClose
	}: {
		isDev: boolean;
		selectedAiProvider: 'gemini' | 'ollama';
		hasDraft: boolean;
		draftCount: number;
		showDraftPanel: boolean;
		showVoiceSettings: boolean;
		isFullscreen: boolean;
		onSelectAiProvider: (provider: 'gemini' | 'ollama') => void;
		onToggleDraftPanel: () => void;
		onToggleVoiceSettings: () => void;
		onToggleFullscreen: () => void;
		onClose: () => void;
	} = $props();
</script>

<!-- Barra superior minimalista -->
<header class="flex min-h-14 shrink-0 items-center justify-between px-4 pt-[env(safe-area-inset-top)] sm:px-6 lg:pt-0">
	<div class="flex items-center gap-2">
		<Sparkles class="size-4 text-primary" />
		<span class="text-sm font-bold tracking-tight text-foreground">Asistente</span>
		<Badge variant="secondary" class="h-5 px-1.5 text-[10px] font-medium">Beta</Badge>
	</div>

	<div class="flex items-center gap-1.5">
		{#if isDev}
			<div class="hidden sm:inline-flex rounded-lg border border-border/70 bg-muted/40 p-0.5 text-[10px] mr-1">
				<button
					type="button"
					onclick={() => onSelectAiProvider('gemini')}
					class="rounded px-2 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'gemini'
						? 'bg-primary text-primary-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					Gemini
				</button>
				<button
					type="button"
					onclick={() => onSelectAiProvider('ollama')}
					class="rounded px-2 py-0.5 font-medium cursor-pointer {selectedAiProvider === 'ollama'
						? 'bg-primary text-primary-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					Ollama
				</button>
			</div>
		{/if}

		{#if hasDraft}
			<Button
				type="button"
				variant={showDraftPanel ? 'secondary' : 'outline'}
				size="sm"
				onclick={onToggleDraftPanel}
				class="h-8 gap-1.5 rounded-xl px-2.5 text-xs font-medium cursor-pointer"
				title={showDraftPanel ? 'Ocultar borrador' : 'Ver borrador'}
			>
				<Layers class="size-3.5 text-primary" />
				<span>Borrador</span>
				<span class="rounded-full bg-primary/15 px-1.5 py-0.2 text-[10px] font-bold text-primary tabular-nums">
					{draftCount}
				</span>
			</Button>
		{/if}

		<Button
			type="button"
			variant="ghost"
			size="icon"
			class="size-8 rounded-xl cursor-pointer {showVoiceSettings
				? 'bg-primary/15 text-primary'
				: 'text-muted-foreground hover:text-foreground'}"
			onclick={onToggleVoiceSettings}
			title="Configurar comandos y atajos de voz"
			aria-label="Configurar comandos y atajos de voz"
			aria-pressed={showVoiceSettings}
		>
			<Settings2 class="size-4" />
		</Button>

		<Button
			type="button"
			variant="ghost"
			size="icon"
			class="hidden lg:inline-flex size-8 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
			onclick={onToggleFullscreen}
			title={isFullscreen ? 'Modo compacto lateral' : 'Pantalla completa'}
			aria-label={isFullscreen ? 'Modo compacto lateral' : 'Pantalla completa'}
		>
			{#if isFullscreen}
				<Minimize2 class="size-4" />
			{:else}
				<Maximize2 class="size-4" />
			{/if}
		</Button>

		<Button
			type="button"
			variant="ghost"
			size="icon"
			class="size-8 rounded-xl text-muted-foreground hover:text-foreground cursor-pointer"
			onclick={onClose}
			title="Cerrar asistente"
			aria-label="Cerrar asistente"
		>
			<X class="size-4" />
		</Button>
	</div>
</header>
