<script lang="ts">
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#lib/components/ui/card';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import { toast } from '#lib/components/ui/toast';
	import type { McpKeyStatus } from '#lib/features/mcp/application/mcp-tenant-auth';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Copy from '@lucide/svelte/icons/copy';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Check from '@lucide/svelte/icons/check';

	let {
		businessId,
		initialStatus
	}: {
		businessId: string;
		initialStatus: McpKeyStatus;
	} = $props();

	let status = $state<McpKeyStatus>({
		enabled: false,
		hasKey: false,
		isExpired: false,
		keyHint: null,
		createdAt: null,
		expiresAt: null
	});
	let rawApiKey = $state<string | null>(null);
	let durationDays = $state<string>('90');
	let busy = $state(false);
	let copiedKey = $state(false);
	let copiedConfig = $state(false);

	$effect(() => {
		status = initialStatus;
		rawApiKey = null;
	});

	async function handleGenerate() {
		busy = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: status.hasKey ? 'rotate_mcp_key' : 'generate_mcp_key',
					durationDays: durationDays ? Number(durationDays) : null
				})
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'No se pudo generar la API key');
			rawApiKey = data.rawApiKey ?? null;
			if (data.mcpKeyStatus) status = data.mcpKeyStatus;
			toast.success(status.hasKey ? 'API key MCP generada' : 'API key MCP creada');
		} catch (err: any) {
			toast.error(err?.message || 'Error generando la API key');
		} finally {
			busy = false;
		}
	}

	async function handleRevoke() {
		busy = true;
		try {
			const res = await fetch('/api/assistant/draft', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId, action: 'revoke_mcp_key' })
			});
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || 'No se pudo revocar la API key');
			rawApiKey = null;
			if (data.mcpKeyStatus) status = data.mcpKeyStatus;
			toast.success('API key MCP revocada');
		} catch (err: any) {
			toast.error(err?.message || 'Error revocando la API key');
		} finally {
			busy = false;
		}
	}

	async function copyText(text: string, which: 'key' | 'config') {
		try {
			await navigator.clipboard.writeText(text);
			if (which === 'key') {
				copiedKey = true;
				setTimeout(() => (copiedKey = false), 2000);
			} else {
				copiedConfig = true;
				setTimeout(() => (copiedConfig = false), 2000);
			}
			toast.success('Copiado al portapapeles');
		} catch {
			toast.error('No se pudo copiar');
		}
	}

	function buildMcpConfigJson(): string {
		const origin = typeof window !== 'undefined' ? window.location.origin : '';
		return JSON.stringify(
			{
				mcpServers: {
					giveos: {
						url: `${origin}/api/mcp`,
						headers: {
							Authorization: `Bearer ${rawApiKey || 'TU_API_KEY_MCP'}`
						}
					}
				}
			},
			null,
			2
		);
	}
</script>

<Card class="border-border shadow-xs">
	<CardHeader class="p-4 sm:p-6 pb-3">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex items-center gap-2">
				<KeyRound class="size-5 text-primary" />
				<div>
					<CardTitle class="text-base sm:text-lg">Servidor MCP (API Key)</CardTitle>
					<CardDescription class="text-xs">
						Conectá clientes externos (Claude, Cursor, Antigravity) para operar este negocio de forma segura.
					</CardDescription>
				</div>
			</div>
			{#if status.hasKey && !status.isExpired}
				<Badge variant="outline" class="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs">
					Activa ({status.keyHint ?? 'gvos_mcp'}…)
				</Badge>
			{:else if status.isExpired}
				<Badge variant="outline" class="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs">
					Expirada
				</Badge>
			{:else}
				<Badge variant="outline" class="text-xs text-muted-foreground">Sin configurar</Badge>
			{/if}
		</div>
	</CardHeader>

	<CardContent class="p-4 sm:p-6 pt-2 space-y-4 text-xs">
		<div class="flex flex-wrap items-center gap-2">
			<select
				aria-label="Vigencia de la API key"
				bind:value={durationDays}
				class="h-8 rounded-lg border border-input bg-background px-2.5 text-base sm:text-xs text-foreground"
			>
				<option value="30">Expira en 30 días</option>
				<option value="90">Expira en 90 días</option>
				<option value="365">Expira en 1 año</option>
				<option value="">Sin vencimiento</option>
			</select>

			<Button
				type="button"
				size="sm"
				disabled={busy}
				class="h-8 gap-1.5 text-xs cursor-pointer"
				onclick={handleGenerate}
			>
				<RefreshCw class="size-3.5 {busy ? 'animate-spin' : ''}" />
				<span>{status.hasKey ? 'Rotar API Key' : 'Generar API Key'}</span>
			</Button>

			{#if status.hasKey}
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={busy}
					class="h-8 gap-1.5 text-xs text-destructive hover:text-destructive cursor-pointer"
					onclick={handleRevoke}
				>
					<Trash2 class="size-3.5" />
					<span>Revocar</span>
				</Button>
			{/if}

			<Button
				type="button"
				size="sm"
				variant="outline"
				class="h-8 gap-1.5 text-xs cursor-pointer ml-auto"
				onclick={() => copyText(buildMcpConfigJson(), 'config')}
			>
				{#if copiedConfig}
					<Check class="size-3.5 text-emerald-500" />
					<span>Config copiada</span>
				{:else}
					<Copy class="size-3.5" />
					<span>Copiar config MCP</span>
				{/if}
			</Button>
		</div>

		{#if rawApiKey}
			<div class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
				<p class="font-semibold text-amber-800 dark:text-amber-200">
					Guardá esta clave ahora: no volverá a mostrarse completa.
				</p>
				<div class="flex items-center gap-2">
					<code class="flex-1 truncate rounded-md bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground border border-border">
						{rawApiKey}
					</code>
					<Button
						type="button"
						size="sm"
						variant="outline"
						class="h-8 gap-1 text-xs cursor-pointer shrink-0"
						onclick={() => copyText(rawApiKey!, 'key')}
					>
						{#if copiedKey}
							<Check class="size-3.5 text-emerald-500" />
						{:else}
							<Copy class="size-3.5" />
						{/if}
						<span>Copiar</span>
					</Button>
				</div>
			</div>
		{/if}
	</CardContent>
</Card>
