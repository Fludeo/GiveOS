<script lang="ts">
	let {
		nameChipLabel = '+ Nombre',
		includeMessageVariable = false,
		definedVariableKeys = [],
		onInsert
	}: {
		nameChipLabel?: string;
		includeMessageVariable?: boolean;
		definedVariableKeys?: string[];
		onInsert: (varKey: string) => void;
	} = $props();
</script>

<div class="flex flex-wrap items-center gap-1">
	<button
		type="button"
		onclick={() => onInsert('nombreCliente')}
		class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
	>
		{nameChipLabel}
	</button>
	<button
		type="button"
		onclick={() => onInsert('telefonoCliente')}
		class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
	>
		+ Teléfono
	</button>
	{#if includeMessageVariable}
		<button
			type="button"
			onclick={() => onInsert('mensaje')}
			class="rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
		>
			+ Mensaje
		</button>
	{/if}
	{#each definedVariableKeys as varKey (varKey)}
		<button
			type="button"
			onclick={() => onInsert(varKey)}
			class="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20 cursor-pointer"
		>
			+ {varKey}
		</button>
	{/each}
</div>
