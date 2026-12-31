# Reglas de Desarrollo y Flujo de Trabajo (AGENT.md)

## 1. Flujo de Trabajo y Despliegues (Staging primero)
- **Staging es el único destino inicial**: Todo feature, refactor, ajuste visual o corrección de bugs debe implementarse, compilarse y desplegarse **primero y únicamente en la rama `staging`** (`https://staging.giveo.net`).
- **Confirmación Obligatoria antes de Producción**: **NUNCA** hacer push ni merge a la rama `main` (Producción / `https://giveo.net`) de forma automática.
- **Paso a Producción**: Una vez desplegado y verificado en Staging, se le debe pedir **confirmación explícita** al usuario. Solo cuando el usuario confirme y apruebe los cambios en Staging, se hace el push a `main`.

## 2. Cambios en Base de Datos y Migraciones Drizzle
- **Generación de Migración Obligatoria**: Por cada cambio realizado en el esquema de base de datos (`src/lib/server/db/schema.ts`), es **obligatorio** generar formalmente la migración con Drizzle ejecutando:
  ```bash
  npm run db:generate
  # o: npx drizzle-kit generate
  ```
- **Integridad de Snapshots**: Esto asegura que se generen tanto el archivo `.sql` como el snapshot correspondiente en `drizzle/meta/` (`_journal.json` y `XXXX_snapshot.json`). No crear migraciones manuales sin snapshot en `meta/`, ya que el migrador de Drizzle en tiempo de ejecución requiere que el diario y los snapshots coincidan.
- **Salvaguardas DDL**: Usar cláusulas defensivas como `IF NOT EXISTS` en los archivos SQL y mantener las salvaguardas directas en `src/lib/server/db/migrate.ts` para garantizar arranque sin caídas.

## 3. Calidad de Código y Verificación
- Antes de commitear y pushear a staging, ejecutar siempre:
  ```bash
  npm run check
  npm run build
  ```

## 4. Arquitectura y Desacoplamiento
- Consultar [ARCHITECTURE.md](./ARCHITECTURE.md) antes de crear nuevos servicios o mover lógica entre features.
- Reglas prácticas obligatorias para cualquier feature o refactor nuevo:
  1. **Sin Service Locators ni DB en `application/`**: no introducir nuevos singletons globales (`get*Service()`) ni llamadas directas a `getServices()` o `getDb()` dentro de `src/lib/features/*/application/`.
  2. **Inyección vía Composition Root**: ensamblar dependencias en `src/lib/server/container.ts` usando `lazy()` y `createAppContainer(overrides)`.
  3. **`domain/` 100% puro**: mantener entidades, validaciones y puertos libres de dependencias de Drizzle, DB, contenedor o `$app/env` para que sean testeables sin DB.
  4. **Eventos y Transacciones**: usar `DomainEventBus` (`#lib/shared/kernel`) para efectos secundarios entre features (notificaciones, auditoría) y `TransactionRunner` para operaciones atómicas.
  5. **Cohesión sobre God Services**: evitar que los servicios crezcan sin límite; extraer casos de uso cohesivos cuando superen ~400–500 líneas.
  6. **Zod como fuente única de verdad**: definir contratos de dominio, enums, payloads de borrador, entradas de herramientas MCP y validación de requests HTTP (`+server.ts`) primero con **Zod** en `domain/` (derivando tipos con `z.infer<typeof ...>`, listas con `.options` y JSON Schemas con `z.toJSONSchema(...)`). No duplicar tipos manuales ni validaciones ad-hoc paralelas que puedan divergir del schema Zod.
