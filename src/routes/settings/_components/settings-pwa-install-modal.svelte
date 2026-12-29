<script lang="ts">
	import { Button } from '#lib/components/ui/button';
	import { ModalShell } from '#lib/components/ui/modal-shell';
	import { pwaStore } from '#lib/pwa.svelte';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Download from '@lucide/svelte/icons/download';
	import Share from '@lucide/svelte/icons/share';
	import X from '@lucide/svelte/icons/x';
</script>

<ModalShell
	open={pwaStore.showManualInstructionsModal}
	onClose={() => (pwaStore.showManualInstructionsModal = false)}
	size="md"
	labelledBy="pwa-modal-title"
	closeLabel="Cerrar instrucciones de instalación"
	panelClass="shadow-xl"
>
	<div class="flex shrink-0 items-start justify-between gap-4 border-b border-border p-5">
		<div class="flex items-center gap-3">
			<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
				<Smartphone class="size-5" />
			</div>
			<div>
				<h2 id="pwa-modal-title" class="text-base font-bold text-foreground">
					Instalar GiveOS en tu dispositivo
				</h2>
				<p class="text-xs text-muted-foreground">
					Tu navegador requiere confirmar desde su menú nativo
				</p>
			</div>
		</div>
		<Button
			type="button"
			size="icon"
			variant="ghost"
			class="size-9 sm:size-8 text-muted-foreground hover:text-foreground cursor-pointer"
			onclick={() => (pwaStore.showManualInstructionsModal = false)}
			aria-label="Cerrar"
		>
			<X class="size-4" />
		</Button>
	</div>

	<div class="min-h-0 flex-1 overflow-y-auto space-y-3 p-5 text-xs text-foreground">
		{#if pwaStore.isIos}
			<div class="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
				<p class="font-bold text-sm flex items-center gap-2">
					<Share class="size-4 text-primary" />
					<span>En iPhone / iPad (Safari):</span>
				</p>
				<ol class="list-decimal pl-5 space-y-1.5 text-muted-foreground">
					<li>Toca el botón <strong class="text-foreground">Compartir</strong> en la barra de Safari.</li>
					<li>Selecciona <strong class="text-foreground">"Agregar a Inicio"</strong>.</li>
					<li>Toca <strong class="text-foreground">"Agregar"</strong> arriba a la derecha.</li>
				</ol>
			</div>
		{:else}
			<div class="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
				<p class="font-bold text-sm flex items-center gap-2">
					<Download class="size-4 text-primary" />
					<span>En Chrome / Edge / Android:</span>
				</p>
				<ol class="list-decimal pl-5 space-y-1.5 text-muted-foreground">
					<li>Si ya está instalada, búscala en tu escritorio o cajón de apps como <strong class="text-foreground">GiveOS</strong>.</li>
					<li>O haz clic en el ícono de <strong class="text-foreground">Instalar</strong> en el extremo derecho de la barra de direcciones (o en el menú <strong class="text-foreground">⋮ → Instalar GiveOS</strong>).</li>
				</ol>
			</div>
		{/if}
	</div>

	<div
		class="flex shrink-0 justify-end border-t border-border bg-muted/20 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:py-3"
	>
		<Button
			type="button"
			size="sm"
			class="h-10 sm:h-9 px-4 cursor-pointer"
			onclick={() => (pwaStore.showManualInstructionsModal = false)}
		>
			Entendido
		</Button>
	</div>
</ModalShell>
