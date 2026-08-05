# PENDIENTES.md — Trabajo en curso (retomar acá)

> Estado de investigaciones/tareas abiertas entre sesiones. Distinto de BACKLOG.md
> (ideas futuras sin compromiso) y DECISIONS.md (decisiones ya cerradas). Cuando un
> pendiente se resuelve, se borra de acá y si generó una decisión relevante se anota
> en DECISIONS.md.

---

## Bug: saldo compartido del dashboard — en investigación (iniciado 2026-08-04)

**Síntoma original:** la tarjeta "Saldo compartido" no cambia al agregar/eliminar
movimientos (persiste incluso con hard refresh), y el número parece incorrecto.

### Ya resuelto
- **La mitad "no se actualiza"** — arreglada el 2026-08-04 con un refetch al recuperar
  foco de la pestaña. Ver DECISIONS.md.
- **Cron de cotizaciones roto** — resuelto el 2026-08-05: faltaba habilitar `pg_net`.
  Ver DECISIONS.md.
- **Backfill de cotizaciones históricas** — resuelto el 2026-08-05: 28.543 filas desde
  ArgentinaDatos. Ver DECISIONS.md. Todos los movimientos del hogar (ARS desde
  2020-05-01, USD desde 2023-12-06) tienen ahora cotización real disponible.

### Ya descartado / cerrado (no re-litigar)
- **No es problema de React ni de remount de la página** — la fórmula recalcula bien
  si los datos de estado cambian.
- **No es el service worker** — `src/sw.ts` solo cachea el shell de la app
  (`precacheAndRoute`), no intercepta llamadas a Supabase.
- **No es problema de RLS** — las policies de `movements` incluyen correctamente
  `shared` y `loan` desde la migración `20260609000002_add_loan_scope.sql`.
- **La fórmula que ignora `kind` (gasto/ingreso) NO es un bug en la práctica** — se
  verificó con SQL que los 23 movimientos `shared`/`loan` de tipo `income` son *todos*
  de la categoría Liquidaciones (pagos de "Saldar deuda"), donde ignorar `kind` y
  guiarse solo por `paid_by` es matemáticamente correcto. No requiere fix.
- **El hueco del 2026-08-01 en la serie MEP no importa.** Es el único día que falta en
  toda la serie (ArgentinaDatos no lo tiene). Ninguna pantalla hace lookup por fecha
  exacta hoy, y cuando se implemente el lookup por movimiento el carry-forward lo
  cubre por diseño.

### Pendiente principal: conversión histórica por movimiento

La regla del `DATA_MODEL.md` (`rate = fx_rate(D, movement.occurred_on).sell`, con
carry-forward) **no está implementada en ninguna pantalla**. Ninguna convierte usando
la cotización del día del movimiento:

| Lugar | Qué usa hoy | ¿Correcto? |
|---|---|---|
| `DashboardPage` — saldo acumulado | última cotización MEP | **no** |
| `DashboardPage` — vista mensual | promedio MEP del mes | **no** (aproximación) |
| `CategoryEvolutionPage` | promedio mensual con carry-forward | **no** (aproximación) |
| `FinancesPage` / `PortfolioAssetPage` | última cotización | sí — valor de hoy |
| `MovementFormPage` (alerta de presupuesto) | última cotización | sí — mes corriente |

Las de portfolio están bien: querés saber cuánto vale tu plata *ahora*. Las de saldo
acumulado e históricos, no. Esta es la causa más probable de que el número del saldo
compartido siga sintiéndose mal ahora que hay cotizaciones reales para todo el rango.

**Siguiente paso:** implementar el lookup histórico por movimiento con carry-forward
y aplicarlo al saldo acumulado y a las vistas históricas. Decidir de paso si conviene
una función/helper compartido en vez de repetir la query en cada página.

### Otros pendientes

1. **Bug real y separado, no resuelto:** el importador CSV genérico (`ImportPage.tsx`,
   línea ~215) no tiene columna para "quién pagó" en movimientos `shared`/`loan` —
   siempre asigna `paid_by = currentUserId` (quien hace la importación), sin importar
   quién pagó en la vida real. No es la causa del bug del saldo (esos movimientos se
   cargaron a mano), pero va a generar saldos mal atribuidos si se usa esa vía.
   Pendiente de arreglar (agregar columna `pagado_por` al CSV, o similar).

2. **Falta de cotización sin aviso en la UI.** Si `convert()` devuelve `null`, el código
   cae a `?? m.amount`, mezclando pesos y dólares en la suma sin avisar. El backfill
   hace que hoy esto no se dispare con los datos actuales, pero el fallback silencioso
   sigue ahí y viola la regla de "marcarlo en la UI" del `DATA_MODEL.md`.
