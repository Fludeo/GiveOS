<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import Terminal from '@lucide/svelte/icons/terminal';
	import X from '@lucide/svelte/icons/x';
	import type { McpKeyStatus } from '#lib/features/mcp/application/mcp-tenant-auth';

	let {
		open = $bindable(false),
		businessName,
		mcpKeyStatus,
		mcpTools,
		selectedDurationDays = $bindable(7),
		newlyGeneratedRawKey,
		isMutatingDraft,
		onGenerateKey,
		onRevokeKey,
		onCopyConfig
	}: {
		open: boolean;
		businessName: string;
		mcpKeyStatus: McpKeyStatus;
		mcpTools: Array<{ name: string }>;
		selectedDurationDays: number;
		newlyGeneratedRawKey: string | null;
		isMutatingDraft: boolean;
		onGenerateKey: () => void;
		onRevokeKey: () => void;
		onCopyConfig: () => void;
	} = $props();
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="mcp-modal-title"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar panel MCP"
			onclick={() => (open = false)}
		></button>

		<div
			class="relative z-10 flex max-h-[88dvh] w-full max-w-full sm:max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl"
		>
			<div class="flex items-start justify-between gap-3 border-b border-border bg-muted/20 px-5 py-4">
				<div class="space-y-1 min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<Terminal class="size-4 text-secondary shrink-0" />
						<h2 id="mcp-modal-title" class="text-sm sm:text-base font-bold text-foreground">
							Servidor MCP · {businessName}
						</h2>
						{#if mcpKeyStatus.enabled}
							<Badge variant="outline" class="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px]">
								Activa ({mcpKeyStatus.keyHint})
							</Badge>
						{:else if mcpKeyStatus.isExpired}
							<Badge variant="outline" class="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px]">
								Expirada
							</Badge>
						{:else}
							<Badge variant="outline" class="text-[11px]">
								Sin llave
							</Badge>
						{/if}
					</div>
					<p class="text-xs text-muted-foreground">
						Conecta clientes MCP externos con acceso seguro a este negocio.
					</p>
				</div>

				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => (open = false)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>

			<div class="flex-1 min-h-0 overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-4 text-xs text-muted-foreground">
				<div class="flex flex-wrap items-center gap-2">
					<select
						bind:value={selectedDurationDays}
						class="h-10 sm:h-9 rounded-lg border border-border bg-background px-2.5 text-base sm:text-xs text-foreground flex-1 sm:flex-none"
					>
						<option value={1}>Duración: 24 horas</option>
						<option value={7}>Duración: 7 días</option>
						<option value={30}>Duración: 30 días</option>
						<option value={90}>Duración: 90 días</option>
						<option value={0}>Sin vencimiento</option>
					</select>

					<Button
						variant="default"
						size="sm"
						onclick={onGenerateKey}
						disabled={isMutatingDraft}
						class="h-10 sm:h-9 text-xs font-semibold cursor-pointer"
					>
						{mcpKeyStatus.hasKey ? 'Regenerar llave' : 'Generar llave MCP'}
					</Button>

					{#if mcpKeyStatus.hasKey}
						<Button
							variant="outline"
							size="sm"
							onclick={onRevokeKey}
							disabled={isMutatingDraft}
							class="h-10 sm:h-9 text-xs text-destructive hover:text-destructive cursor-pointer"
						>
							Revocar
						</Button>
					{/if}
				</div>

				<p class="leading-relaxed">
					Por seguridad, GiveOS almacena únicamente el <strong>hash SHA-256</strong> de la llave. La
					llave completa se muestra <strong>una sola vez</strong> al momento de generarla.
					{#if mcpKeyStatus.expiresAt}
						<span>
							· Vence: <strong>{new Date(mcpKeyStatus.expiresAt).toLocaleString()}</strong>
						</span>
					{/if}
				</p>

				{#if newlyGeneratedRawKey}
					<div class="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<p class="font-semibold text-emerald-900 dark:text-emerald-200">
								🔑 Copia esta configuración ahora (no volverá a mostrarse al salir):
							</p>
							<Button variant="outline" size="sm" onclick={onCopyConfig} class="h-8 text-xs cursor-pointer">
								Copiar JSON
							</Button>
						</div>
						<pre
							class="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground">{JSON.stringify(
								{
									mcpServers: {
										[`giveos-${businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`]: {
											url: `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'}/api/mcp`,
											headers: {
												Authorization: `Bearer ${newlyGeneratedRawKey}`
											}
										}
									}
								},
								null,
								2
							)}</pre>
					</div>
				{/if}

				<div class="space-y-1.5">
					<p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
						Herramientas disponibles ({mcpTools.length})
					</p>
					<div class="flex flex-wrap gap-1.5">
						{#each mcpTools as tool (tool.name)}
							<Badge variant="outline" class="font-mono text-[11px]">{tool.name}</Badge>
						{/each}
					</div>
				</div>
			</div>
		</div>
	</div>
{/if}
