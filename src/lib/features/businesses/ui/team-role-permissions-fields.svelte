<script lang="ts">
	import type { BusinessRole } from '#lib/features/businesses/domain/business.entity';
	import {
		MEMBER_PERMISSION_PRESETS,
		MEMBER_SECTION_OPTIONS,
		type MemberSection
	} from '#lib/features/businesses/domain/permissions';
	import { Label } from '#lib/components/ui/label';

	let {
		actorRole,
		role = $bindable<'admin' | 'member'>('member'),
		permissions = $bindable<MemberSection[]>([]),
		showPresets = false,
		operatorSubtitle = 'Eliges qué secciones ve'
	}: {
		actorRole: BusinessRole;
		role?: 'admin' | 'member';
		permissions?: MemberSection[];
		showPresets?: boolean;
		operatorSubtitle?: string;
	} = $props();

	function togglePermission(key: MemberSection) {
		permissions = permissions.includes(key)
			? permissions.filter((p) => p !== key)
			: [...permissions, key];
	}
</script>

{#if actorRole === 'owner'}
	<div class="space-y-1.5">
		<Label>Rol</Label>
		<div class="grid grid-cols-2 gap-2">
			<button
				type="button"
				onclick={() => (role = 'member')}
				class="rounded-xl border p-3 text-left transition-colors cursor-pointer {role ===
				'member'
					? 'border-primary bg-primary/5'
					: 'border-border hover:bg-muted/40'}"
			>
				<p class="text-xs font-semibold text-foreground">Operador</p>
				<p class="text-[11px] text-muted-foreground">{operatorSubtitle}</p>
			</button>
			<button
				type="button"
				onclick={() => (role = 'admin')}
				class="rounded-xl border p-3 text-left transition-colors cursor-pointer {role ===
				'admin'
					? 'border-primary bg-primary/5'
					: 'border-border hover:bg-muted/40'}"
			>
				<p class="text-xs font-semibold text-foreground">Encargado</p>
				<p class="text-[11px] text-muted-foreground">Acceso operativo completo</p>
			</button>
		</div>
	</div>
{/if}

{#if role === 'member'}
	<div class="space-y-2.5">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<Label>Secciones habilitadas</Label>
			{#if showPresets}
				<div class="flex flex-wrap gap-1">
					{#each Object.entries(MEMBER_PERMISSION_PRESETS) as [presetKey, preset] (presetKey)}
						<button
							type="button"
							onclick={() => (permissions = [...preset.permissions])}
							class="rounded-lg border border-border bg-muted/40 px-2 py-1 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
						>
							{preset.label}
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<div class="grid gap-2 sm:grid-cols-2">
			{#each MEMBER_SECTION_OPTIONS as opt (opt.key)}
				{@const checked = permissions.includes(opt.key)}
				<label
					class="flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition-colors {checked
						? 'border-primary/60 bg-primary/5'
						: 'border-border hover:bg-muted/30'}"
				>
					<input
						type="checkbox"
						checked={checked}
						onchange={() => togglePermission(opt.key)}
						class="mt-0.5 rounded border-border text-primary"
					/>
					<div class="min-w-0">
						<p class="text-xs font-semibold text-foreground">{opt.label}</p>
						<p class="text-[11px] text-muted-foreground">{opt.description}</p>
					</div>
				</label>
			{/each}
		</div>
	</div>
{/if}
