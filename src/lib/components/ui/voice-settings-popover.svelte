<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import type { VoiceSettings } from './voice-hold-helpers';

	let {
		settings = $bindable(),
		capturingShortcut = $bindable(),
		enableShortcuts,
		popoverPlacement,
		onSave,
		onClose
	}: {
		settings: VoiceSettings;
		capturingShortcut: 'ptt' | 'lock' | null;
		enableShortcuts: boolean;
		popoverPlacement: 'top' | 'bottom';
		onSave: () => void;
		onClose: () => void;
	} = $props();
</script>

<!-- Popover de configuración de comandos y atajos -->
<div
	class="pointer-events-auto absolute right-0 z-50 w-64 rounded-2xl border border-border bg-card/95 p-3 text-xs shadow-2xl backdrop-blur-md space-y-2.5 {popoverPlacement === 'bottom'
		? 'top-full mt-2.5'
		: 'bottom-full mb-2.5'}"
>
	<div class="flex items-center justify-between border-b border-border/60 pb-1.5">
		<span class="font-semibold text-foreground">Comandos y atajos de voz</span>
		<button
			type="button"
			onclick={onClose}
			class="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
			aria-label="Cerrar configuración"
		>
			<X class="size-3.5" />
		</button>
	</div>

	<div class="space-y-2">
		<label class="block space-y-1">
			<span class="text-[11px] text-muted-foreground">Palabra para enviar</span>
			<input
				type="text"
				bind:value={settings.sendPhrase}
				oninput={onSave}
				class="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
				placeholder="enviar"
			/>
		</label>

		<label class="block space-y-1">
			<span class="text-[11px] text-muted-foreground">
				Palabra para borrar (también "{settings.clearPhrase} 3")
			</span>
			<input
				type="text"
				bind:value={settings.clearPhrase}
				oninput={onSave}
				class="w-full rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
				placeholder="borrar"
			/>
		</label>

		{#if enableShortcuts}
			<div class="grid grid-cols-2 gap-1.5 pt-1">
				<div class="space-y-1">
					<span class="block text-[10px] text-muted-foreground">Mantener (PTT)</span>
					<button
						type="button"
						onclick={() => (capturingShortcut = capturingShortcut === 'ptt' ? null : 'ptt')}
						class="w-full truncate rounded-lg border px-2 py-1 text-[11px] font-mono cursor-pointer {capturingShortcut === 'ptt'
							? 'border-primary bg-primary/15 text-primary'
							: 'border-border bg-background text-foreground hover:bg-muted'}"
					>
						{capturingShortcut === 'ptt' ? 'Presioná...' : settings.pttShortcut}
					</button>
				</div>
				<div class="space-y-1">
					<span class="block text-[10px] text-muted-foreground">Trabar (Lock)</span>
					<button
						type="button"
						onclick={() => (capturingShortcut = capturingShortcut === 'lock' ? null : 'lock')}
						class="w-full truncate rounded-lg border px-2 py-1 text-[11px] font-mono cursor-pointer {capturingShortcut === 'lock'
							? 'border-primary bg-primary/15 text-primary'
							: 'border-border bg-background text-foreground hover:bg-muted'}"
					>
						{capturingShortcut === 'lock' ? 'Presioná...' : settings.lockShortcut}
					</button>
				</div>
			</div>
		{/if}
	</div>

	<p class="text-[10px] leading-snug text-muted-foreground">
		Se apaga solo tras 15s de silencio sin enviar y conserva tu texto.
	</p>
</div>
