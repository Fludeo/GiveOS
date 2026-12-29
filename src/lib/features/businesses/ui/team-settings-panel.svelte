<script lang="ts">
	import type { BusinessRole, BusinessTeamMember } from '#lib/features/businesses/domain/business.entity';
	import {
		MEMBER_SECTION_OPTIONS,
		type MemberSection
	} from '#lib/features/businesses/domain/permissions';
	import { ActionMenu } from '#lib/components/ui/action-menu';
	import { Button } from '#lib/components/ui/button';
	import { Badge } from '#lib/components/ui/badge';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import Users from '@lucide/svelte/icons/users';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Copy from '@lucide/svelte/icons/copy';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Power from '@lucide/svelte/icons/power';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TeamMemberModals from './team-member-modals.svelte';

	let {
		businessId,
		businessSlug,
		currentUserId,
		actorRole
	}: {
		businessId: string;
		businessSlug: string | null;
		currentUserId: string;
		actorRole: BusinessRole;
	} = $props();

	let members = $state<BusinessTeamMember[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);

	let showCreateModal = $state(false);
	let editingMember = $state<BusinessTeamMember | null>(null);
	let resettingMember = $state<BusinessTeamMember | null>(null);

	const sectionLabelMap = Object.fromEntries(
		MEMBER_SECTION_OPTIONS.map((opt) => [opt.key, opt.label])
	) as Record<MemberSection, string>;

	const staffLoginUrl = $derived.by(() => {
		if (!businessSlug) return '';
		const origin = typeof window !== 'undefined' ? window.location.origin : '';
		return `${origin}/login?mode=staff&shop=${encodeURIComponent(businessSlug)}`;
	});

	async function loadMembers() {
		if (!businessId) return;
		loading = true;
		loadError = null;
		try {
			const res = await fetch(`/api/team?businessId=${encodeURIComponent(businessId)}`);
			const data = await res.json();
			if (!res.ok) {
				loadError = data?.error || 'No se pudo cargar el equipo.';
			} else {
				members = Array.isArray(data.members) ? data.members : [];
			}
		} catch {
			loadError = 'Error de conexión cargando el equipo.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (businessId) {
			void loadMembers();
		}
	});

	function copyStaffLink() {
		if (!staffLoginUrl) return;
		navigator.clipboard.writeText(staffLoginUrl);
		toast.success('Enlace copiado', 'Comparte este acceso directo con tus empleados.');
	}

	async function handleToggleActive(member: BusinessTeamMember) {
		const nextActive = !member.isActive;
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(member.userId)}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					businessId,
					action: 'update',
					isActive: nextActive
				})
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo cambiar el estado', data?.error || 'Error.');
				return;
			}
			toast.success(
				nextActive ? 'Cuenta activada' : 'Cuenta desactivada',
				nextActive
					? `${member.name} ya puede iniciar sesión nuevamente.`
					: `Se cerró la sesión de ${member.name}.`
			);
			await loadMembers();
		} catch {
			toast.error('Error de red', 'No se pudo cambiar el estado.');
		}
	}

	async function handleDeleteMember(member: BusinessTeamMember) {
		const label = member.staffUsername ? `@${member.staffUsername}` : member.name;
		try {
			const res = await fetch(`/api/team/${encodeURIComponent(member.userId)}`, {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId })
			});
			const data = await res.json();
			if (!res.ok) {
				toast.error('No se pudo eliminar', data?.error || 'Error eliminando miembro.');
				return;
			}
			toast.success('Miembro eliminado', `${label} fue removido del negocio.`);
			await loadMembers();
		} catch {
			toast.error('Error de red', 'No se pudo eliminar el miembro.');
		}
	}

	function canModifyTarget(member: BusinessTeamMember): boolean {
		if (member.userId === currentUserId) return false;
		if (member.role === 'owner') return false;
		if (actorRole === 'admin' && member.role === 'admin') return false;
		return actorRole === 'owner' || actorRole === 'admin';
	}
</script>

<div class="space-y-5">
	<!-- Acceso rápido para empleados -->
	<Card class="border-border shadow-xs">
		<CardHeader class="pb-3">
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div>
					<CardTitle class="flex items-center gap-2 text-base">
						<Users class="size-4.5 text-primary" />
						<span>Equipo y Permisos</span>
					</CardTitle>
					<CardDescription>
						Crea cuentas operativas con usuario y contraseña sin usar emails personales.
					</CardDescription>
				</div>

				<Button
					type="button"
					size="sm"
					onclick={() => (showCreateModal = true)}
					disabled={!businessSlug}
					class="gap-1.5 cursor-pointer"
				>
					<UserPlus class="size-4" />
					<span>Nuevo miembro</span>
				</Button>
			</div>
		</CardHeader>
		<CardContent class="space-y-3">
			{#if !businessSlug}
				<div class="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-700 dark:text-amber-300">
					Para crear cuentas de empleados, primero configura el <strong>Enlace de tu tienda</strong> en la pestaña <strong>General</strong>.
				</div>
			{:else}
				<div class="flex flex-col gap-2 rounded-xl border border-border bg-muted/30 p-3.5 sm:flex-row sm:items-center sm:justify-between">
					<div class="min-w-0 space-y-0.5">
						<p class="text-xs font-semibold text-foreground">
							Acceso para empleados · Código de tienda: <span class="font-mono text-primary">{businessSlug}</span>
						</p>
						<p class="truncate text-[11px] text-muted-foreground">{staffLoginUrl}</p>
					</div>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onclick={copyStaffLink}
						class="gap-1.5 shrink-0 cursor-pointer"
					>
						<Copy class="size-3.5" />
						<span>Copiar enlace</span>
					</Button>
				</div>
			{/if}
		</CardContent>
	</Card>

	<!-- Lista de miembros -->
	<Card class="border-border shadow-xs">
		<CardHeader class="pb-3">
			<CardTitle class="text-base">Miembros del negocio</CardTitle>
		</CardHeader>
		<CardContent>
			{#if loading}
				<div class="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
					<LoaderCircle class="size-4 animate-spin" />
					<span>Cargando equipo...</span>
				</div>
			{:else if loadError}
				<p class="py-4 text-xs text-destructive">{loadError}</p>
			{:else if members.length === 0}
				<p class="py-4 text-xs text-muted-foreground">No hay miembros registrados.</p>
			{:else}
				<div class="divide-y divide-border/70">
					{#each members as member (member.userId)}
						{@const editable = canModifyTarget(member)}
						<div class="flex items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0">
							<div class="min-w-0 space-y-1.5">
								<div class="flex flex-wrap items-center gap-2">
									<span class="text-sm font-semibold text-foreground">{member.name}</span>
									{#if member.role === 'owner'}
										<Badge variant="default" class="text-[10px]">Dueño</Badge>
									{:else if member.role === 'admin'}
										<Badge variant="secondary" class="text-[10px]">Encargado</Badge>
									{:else}
										<Badge variant="outline" class="text-[10px]">Operador</Badge>
									{/if}
									{#if !member.isActive}
										<Badge variant="destructive" class="text-[10px]">Desactivado</Badge>
									{/if}
								</div>

								<p class="text-xs text-muted-foreground">
									{#if member.isStaffAccount && member.staffUsername}
										Usuario: <span class="font-mono font-medium text-foreground">@{member.staffUsername}</span>
									{:else}
										{member.email}
									{/if}
								</p>

								{#if member.role === 'member'}
									<div class="flex flex-wrap gap-1 pt-0.5">
										{#if member.permissions.length === 0}
											<span class="text-[11px] italic text-amber-600 dark:text-amber-400">
												Sin secciones habilitadas
											</span>
										{:else}
											{#each member.permissions as perm (perm)}
												<span class="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-foreground">
													{sectionLabelMap[perm] ?? perm}
												</span>
											{/each}
										{/if}
									</div>
								{:else}
									<p class="text-[11px] text-muted-foreground">
										{member.role === 'owner'
											? 'Acceso completo al negocio, equipo y facturación.'
											: 'Acceso completo operativo e integraciones.'}
									</p>
								{/if}
							</div>

							{#if editable}
								<ActionMenu
									triggerVariant="outline"
									items={[
										{
											label: 'Editar permisos',
											icon: Pencil,
											onclick: () => (editingMember = member)
										},
										{
											label: 'Cambiar contraseña',
											icon: KeyRound,
											hidden: !member.isStaffAccount,
											onclick: () => (resettingMember = member)
										},
										{
											label: member.isActive ? 'Desactivar acceso' : 'Reactivar acceso',
											icon: Power,
											variant: member.isActive ? 'warning' : 'primary',
											onclick: () => handleToggleActive(member)
										},
										{
											label: 'Eliminar miembro',
											icon: Trash2,
											variant: 'destructive',
											holdToConfirm: true,
											separatorBefore: true,
											onclick: () => handleDeleteMember(member)
										}
									]}
								/>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</CardContent>
	</Card>
</div>

<TeamMemberModals
	{businessId}
	{actorRole}
	bind:showCreateModal
	bind:editingMember
	bind:resettingMember
	onMembersChanged={loadMembers}
/>
