---
name: giveos-ai-flows
description: Especialista en flujos de IA de GiveOS (estados, transiciones ai/deterministic/manual, acciones onEnter y transitions.actions, plantillas, canvas, MCP y chat). Activar al diseñar, modificar o depurar cualquier funcionalidad relacionada con flujos de agentes IA en GiveOS.
---

# GiveOS AI Flows Specialist

Guía de sincronización e invariantes para modificar flujos conversacionales de IA, transiciones, acciones programáticas, canvas visual, plantillas y herramientas MCP en **GiveOS** sin omitir ninguna capa.

## Mapa de sincronización (7 capas)

Cuando agregues, renombres o cambies un campo de estado, transición o acción, revisá estas 7 capas en orden:

1. **Dominio y diff funcional**
   - `src/lib/features/ai/domain/agent-flow.entity.ts`
   - Actualizar `AgentFlowState`, `AgentFlowTransition`, `ResolvedManualTransition` (si aplica al chat), `normalizeLifecycleActionsForDiff`, `normalizeStateForDiff`, `normalizeTransitionForDiff`, `hasUnpublishedFlowChanges` y `resolveManualTransitionsForState`.
2. **Esquemas Zod**
   - `src/lib/features/ai/domain/agent-flow.schema.ts`
   - `src/lib/features/drafts/domain/draft-schema-registry.ts`
3. **Normalización y validación del grafo**
   - `src/lib/features/ai/domain/agent-flow-validation.ts` (`normalizeStates`, `validateFlowGraph`).
4. **Runtime y API**
   - `src/lib/features/ai/application/bot-flow-runtime.ts`
   - `src/lib/features/ai/application/state-lifecycle-runner.ts`
   - `src/lib/features/ai/application/bot-tool-executor.ts`
   - `src/routes/api/integrations/whatsapp/chat/flow-advance/+server.ts`
5. **UI de Chat (`/messages`)**
   - `src/lib/features/messaging/domain/chat.entity.ts` (`ChatFlowManualTransition` y relacionados)
   - `src/routes/messages/+page.svelte`
   - `src/routes/messages/_components/chat-composer.svelte`
   - `src/routes/messages/_components/chat-manual-transition-modal.svelte`
6. **Editor de flujos y Canvas (`/ai/flows`)**
   - `src/routes/ai/_components/flow-canvas-serializer.ts` (`hydrateBlocksFromStates`, `serializeBlocksToStates`)
   - `src/routes/ai/_components/flow-canvas-operations.ts`
   - `src/routes/ai/_components/flow-list-view.svelte`
   - `src/routes/ai/_components/flow-transition-inspector.svelte`
   - `src/routes/ai/_components/flow-transition-manual-fields.svelte`
   - `src/routes/ai/_components/flow-state-inspector.svelte`
7. **Plantillas, recetas y MCP**
   - `src/lib/features/ai/domain/agent-flow-templates.ts`
   - `src/lib/features/ai/domain/agent-flow-recipes.ts`
   - `src/lib/features/mcp/application/mcp-registry.service.ts`
   - `src/lib/features/mcp/domain/mcp-instructions.ts`

## Invariantes obligatorios

- **Solo 2 momentos de acciones**:
  - En el estado solo existe `onEnter` (`notify`, `pause_bot`, `resume_bot`, `set_variables`, `log_event`).
  - En `transitions[].actions` se ejecutan antes de cambiar de estado y admiten además `commit_draft`, `discard_draft` y `reset_flow`.
  - **Nunca** reintroducir `onExit` ni `onMessage`.
- **Persistencia dispersa de defaults**:
  - Campos booleanos activos por defecto (`enabled`, `autoRespond`, `requireConfirmation`) se omiten cuando son `true`/`undefined` y se persisten explícitamente solo cuando son `false`.
  - Mantener la equivalencia `undefined` ↔ `true` dentro de `normalizeTransitionForDiff` para evitar falsos positivos en `hasUnpublishedFlowChanges`.
- **Diff funcional limpio**:
  - Ignorar coordenadas visuales (`position`) y metadatos sintéticos (`groupId`, ids generados) al comparar borrador vs. versión publicada.
- **Advertencias y seguridad del flujo**:
  - Preservar la advertencia `human_state_auto_reset` cuando un estado orientado a atención humana usa reinicio automático.
  - Preservar la confirmación modal por defecto en transiciones manuales (`requireConfirmation !== false` cuando no hay `inputFields`, y sin doble modal cuando ya existen `inputFields`).
  - Preservar la protección anti-fuga de contexto interno (`src/lib/features/ai/domain/prompt-guard.utils.ts`) y el alcance por estado de `allowedTools` / `allowedNotificationTopicIds`.

## Verificación requerida

Correr siempre los tests afectados y el typecheck antes de cerrar:

- `src/lib/features/ai/domain/agent-flow.entity.test.ts`
- `src/lib/features/ai/domain/agent-flow-validation.test.ts`
- `src/lib/features/ai/domain/agent-flow-templates.test.ts`
- `src/routes/ai/_components/flow-canvas-serializer.test.ts`
- `src/lib/features/ai/application/state-lifecycle-runner.test.ts`
- `npm run check` (0 errores, 0 advertencias)
