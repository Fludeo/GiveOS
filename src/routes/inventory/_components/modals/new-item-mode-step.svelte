<script lang="ts">
	import type { ReplenishmentMode } from '#lib/features/items/domain/item.entity';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Factory from '@lucide/svelte/icons/factory';
	import Repeat from '@lucide/svelte/icons/repeat';

	interface Props {
		selectedMode: ReplenishmentMode;
		onSelectMode: (mode: ReplenishmentMode) => void;
	}

	let { selectedMode, onSelectMode }: Props = $props();
</script>

<div class="grid grid-cols-1 gap-3">
	<button
		type="button"
		onclick={() => onSelectMode('buy')}
		class="flex items-start gap-3.5 rounded-xl border-2 p-4 text-left transition-all hover:bg-muted/30 {selectedMode === 'buy' ? 'border-primary bg-primary/5 shadow-xs' : 'border-border'}"
	>
		<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-tertiary/20 text-yellow-800 dark:text-yellow-300">
			<ShoppingCart class="size-5" />
		</div>
		<div class="space-y-0.5">
			<p class="text-sm font-bold text-foreground">Compra</p>
			<p class="text-xs text-muted-foreground leading-relaxed">
				Se adquiere a proveedores. Ideal para ingredientes base, envases o productos de reventa.
			</p>
		</div>
	</button>

	<button
		type="button"
		onclick={() => onSelectMode('make')}
		class="flex items-start gap-3.5 rounded-xl border-2 p-4 text-left transition-all hover:bg-muted/30 {selectedMode === 'make' ? 'border-secondary bg-secondary/5 shadow-xs' : 'border-border'}"
	>
		<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary/15 text-secondary">
			<Factory class="size-5" />
		</div>
		<div class="space-y-0.5">
			<p class="text-sm font-bold text-foreground">Producción</p>
			<p class="text-xs text-muted-foreground leading-relaxed">
				Se fabrica internamente usando una receta, rendimiento y regla de loteo.
			</p>
		</div>
	</button>

	<button
		type="button"
		onclick={() => onSelectMode('both')}
		class="flex items-start gap-3.5 rounded-xl border-2 p-4 text-left transition-all hover:bg-muted/30 {selectedMode === 'both' ? 'border-primary bg-primary/5 shadow-xs' : 'border-border'}"
	>
		<div class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
			<Repeat class="size-5" />
		</div>
		<div class="space-y-0.5">
			<p class="text-sm font-bold text-foreground">Ambos (Compra y Producción)</p>
			<p class="text-xs text-muted-foreground leading-relaxed">
				Puedes comprarlo hecho o producirlo con receta según convenga en cada planificación.
			</p>
		</div>
	</button>
	<p class="text-[11px] text-muted-foreground text-center pt-1">
		Podés cambiar el modo de obtención después en cualquier momento desde Ajustar artículo.
	</p>
</div>
