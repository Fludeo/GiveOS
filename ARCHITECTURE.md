# Arquitectura de GiveOS (`ARCHITECTURE.md`)

Este documento define la arquitectura objetivo y las reglas de diseño de **GiveOS**, pensadas para mantener el código desacoplado, testeable sin base de datos y preparado para escalar sin sobre-ingeniería.

---

## 1. Estilo Arquitectónico

**Monolito Modular Pragmático por Vertical Slices + Composition Root Funcional con `lazy()`** (TypeScript puro, sin librerías de DI externas como `tsyringe`, sin decorators ni `reflect-metadata`).

### Principios rectores
- **Vertical Slices por dominio** en `src/lib/features/<feature>/`: cada módulo agrupa su propio `domain/`, `application/`, `infrastructure/` y `ui/`.
- **Inyección de Dependencias explícita y lazy**: todas las dependencias se ensamblan en un único Composition Root (`src/lib/server/container.ts`) mediante `lazy()` (`#lib/shared/kernel`), evitando instanciar módulos que no se usan en la petición actual (por ejemplo, `hooks.server.ts` solo resuelve `authService` y `betterAuth`).
- **Tests instantáneos**: la lógica de negocio y los servicios de aplicación deben poder instanciarse con `createAppContainer(overrides)` o pasando mocks por constructor, sin requerir DB ni red.

---

## 2. Capas por Feature

Dentro de `src/lib/features/<feature>/`:

1. **`domain/`**
   - Entidades, tipos de dominio, reglas de negocio puras, validaciones y puertos (`I*Repository`, ports).
   - **Prohibido**: importar `drizzle-orm`, `#lib/server/db`, `#lib/server/container`, `$app/env` o módulos `infrastructure/`/`application/` de otros features.
2. **`application/`**
   - Casos de uso y servicios coordinadores. Reciben sus dependencias (repositorios, `TransactionRunner`, `DomainEventBus`, otros puertos) por constructor o parámetros.
   - **Prohibido en código nuevo**: llamar a `getServices()`, `getDb()`, o singletons globales `get*Service()` dentro de `application/`.
3. **`infrastructure/`**
   - Implementaciones concretas con Drizzle ORM y adaptadores externos (Gemini, Ollama, WhatsApp/Zernio/Baileys, WebPush).
4. **`ui/`**
   - Componentes Svelte específicos del dominio.

### Pragmatismo en puertos
- **Sí usar interfaces/puertos** en bordes externos o volátiles (proveedores de IA, canales de mensajería, notificaciones push, transacciones, cachés/schedulers) y en repositorios de agregados complejos (`items`, `recipes`, `orders`, `agent_flows`).
- **No crear boilerplate innecesario** para consultas simples de solo lectura (ej. reportes agregados o métricas): funciones de lectura que reciban `db` son aceptables en `infrastructure/`.

### Contratos y Validación (Zod como Fuente Única de Verdad)
- Los schemas Zod puros viven en `src/lib/features/<feature>/domain/*.schema.ts` o `*.entity.ts` (sin imports de Drizzle, DB ni `$app/env`).
- Los tipos de TypeScript se infieren con `z.infer<typeof schema>`, los enums se obtienen desde `schema.options`, y los JSON Schemas para IA/MCP se generan con `z.toJSONSchema(schema)`.
- Los handlers HTTP (`+server.ts`) validan `request.json()` y `searchParams` con `.safeParse(...)` reutilizando esos mismos schemas, evitando duplicar validaciones manuales o tipos paralelos.

---

## 3. Reglas de Fronteras entre Features

- **Shared Kernel (`src/lib/shared/kernel/`)**: aloja contratos y utilidades transversales (`lazy`, `TransactionRunner`, `DomainEventBus`, `DEFAULT_BUSINESS_TIMEZONE`) para evitar que un feature importe constantes o tipos internos de otro dominio sin relación (ej. `items` no debe depender de `orders`).
- **Efectos secundarios desacoplados**: las acciones secundarias no transaccionales (ej. enviar notificaciones WebPush al crear una orden sin confirmar) se emiten mediante `DomainEventBus` tipado y se suscriben en el Composition Root.
- **Atomicidad**: las operaciones que requieren transacción SQL reciben `TransactionRunner` inyectado en lugar de acoplarse directamente a `#lib/server/db`.
- **Evitar God Services y God Components**: cuando un servicio supere ~400–500 líneas o mezcle múltiples responsabilidades (ej. catálogo + disponibilidad + ciclo de vida de órdenes), extraer casos de uso cohesivos (`create-order`, `availability`, `bot-flow-runtime`, `bot-tool-executor`).

---

## 4. Composition Root (`src/lib/server/container.ts`)

El contenedor se construye con `createAppContainer(overrides?: AppContainerOverrides)`:

- **`lazy(name, factory)`**: memoiza la instancia tras el primer acceso y mantiene un stack de resolución para detectar dependencias circulares en runtime con un error explícito.
- **Getters enumerables**: `createAppContainer` retorna getters lazy (`get authService() { return authService(); }`, etc.), de modo que desestructurar `const { authService, betterAuth } = getServices()` solo instancia lo necesario y sus dependencias transitivas.
- **Singleton en staging/producción**: en entornos compilados (`!dev`), `getServices()` reutiliza un único contenedor singleton lazy durante toda la vida del proceso; en desarrollo local (`dev`) crea un contenedor fresco por llamada para no romper el HMR.
- **Overrides para tests**: permite reemplazar cualquier repositorio, puerto, `transactionRunner` o `eventBus` sin tocar la DB real.

---

## 5. Hoja de Ruta de Migración Incremental

- [x] **Fase 0 — Shared Kernel y Composition Root Lazy**: crear `src/lib/shared/kernel/` (`lazy`, `TransactionRunner`, `DomainEventBus`, `DEFAULT_BUSINESS_TIMEZONE`), refactorizar `src/lib/server/container.ts` con `createAppContainer(overrides)` y getters lazy, desacoplar `OrderService` de `notifications` vía `DomainEventBus` y limpiar dependencias de `DEFAULT_BUSINESS_TIMEZONE` en `items`/`recipes`.
- [x] **Fase 1 — Desacoplar el núcleo transaccional**: inyectar `TransactionRunner` en `ItemService` y `RecipeService`, introducir puertos (`IRecipeCostReader`, `IStockExpiryReconciler`, `IStockExpiryCache`) para romper el acoplamiento entre `items` y `recipes` y sacar el caché de vencimientos de `globalThis`.
- [x] **Fase 2 — Desacoplar IA, Mensajería, MCP e Integraciones**: introducir puertos (`IAgentFlowRepository`, `IAiUsageRepository`, `INotificationPort`, `IBotProcessorPort`), cablear `AgentFlowService`, `AiCreditsService`, `ChatService`, `EcommerceBotService` y `AssistantChatService` en el Composition Root (`src/lib/server/container.ts`) y romper el ciclo `ChatService ↔ EcommerceBotService` vía `DomainEventBus` + lazy port.
- [x] **Fase 3 — Partir God Services y God Components**: dividir `order.service.ts` (`SalesCatalogService`, `OrderForecastService`, `order-fulfillment-sim.ts`, `OrderService`) y `ecommerce-bot.service.ts` (`bot-flow-runtime.ts`, `bot-tool-executor.ts`, `bot-order-drafts.helper.ts`, `EcommerceBotService`), y extraer subcomponentes cohesivos de `agent-flow-canvas.svelte` (`flow-coherence-popover`, `flow-transition-inspector`, `flow-state-inspector`) y `messages/+page.svelte` (`chat-order-side-panel`, `chat-action-modals`).
- [x] **Fase 4 (Parcial — Colas duraderas y Rate Limiting con `pg-boss`)**: abstraer un puerto `IJobQueue` (`PgBossJobQueue` sobre PostgreSQL en staging/producción + `InMemoryJobQueue` en PGlite/tests) con `TokenBucketRateLimiter` y manejo de `429 Retry-After` para:
  - Envíos salientes a WhatsApp/Zernio (`zernio.send_message`, regulado por `ZERNIO_RATE_LIMIT_RPM`, prioridad manual > bot, fairness por `businessId`, `Idempotency-Key` fija por job).
  - Debounce durable de respuestas del bot (`bot.debounced_reply`).
  - Notificaciones Web Push con reintento automático (`notifications.web_push`).
  - *(Pendiente solo si se despliegan >1 réplica Node: abstraer SSE `listenersByBusiness` detrás de `IRealtimeChannelBus` con Redis Pub/Sub).*
