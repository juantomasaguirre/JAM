# PENDIENTES.md — Trabajo en curso (retomar acá)

> Estado de investigaciones/tareas abiertas entre sesiones. Distinto de BACKLOG.md
> (ideas futuras sin compromiso) y DECISIONS.md (decisiones ya cerradas). Cuando un
> pendiente se resuelve, se borra de acá y si generó una decisión relevante se anota
> en DECISIONS.md.

---

## Migrar a las API keys nuevas de Supabase — ANTES de "early 2027"

El dashboard avisa: *"Legacy API keys will be retired in early 2027"*. Las legacy son
la `anon` y la `service_role` (JWT que empiezan con `eyJ`). Hay que pasar a
`sb_publishable_...` y `sb_secret_...`. Qué depende hoy de las legacy:
- **Frontend:** `VITE_SUPABASE_ANON_KEY` en `.env`, `.env.production` y las variables
  de Cloudflare Pages. Si se retira sin migrar, **la app deja de andar entera**.
- **Keepalive:** lee la anon key de `.env.production`.
- **Cron de recordatorios:** el secreto `service_role_key` en Vault. Ojo: `sb_secret_` no
  es un JWT, así que el gateway con verificación de JWT lo va a rechazar. Probablemente
  haya que deployar `send-payment-reminders` con `--no-verify-jwt` y validar la clave
  adentro de la función. Revisar la documentación de Supabase en el momento.
- **Edge Functions:** usan `SUPABASE_SERVICE_ROLE_KEY`, que inyecta Supabase. Verificar
  qué hace Supabase con esa variable cuando se retiren las legacy.

---

## Recordatorios de pago: prueba real pendiente (2026-11-26)

Arreglado y aplicado (detalle en DECISIONS.md). La invocación manual del 2026-11-26
pasó de 401 a **200** (`no payments due`). Falta ver una notificación real: los pagos
vencen los días 3, 4 y 5, y el aviso sale el día anterior, así que **el 2 de diciembre**
tendría que llegar el primero. Si no llega, verificar en la respuesta HTTP real y **no**
en `cron.job_run_details` (ese dice `succeeded` aunque la función devuelva 401):

```sql
select status_code, created, left(content, 200)
from net._http_response
order by id desc
limit 5;
```

Se espera 200. `net._http_response` guarda solo unas horas: mirar el mismo día de la
corrida (12:00 UTC). La prueba real con notificación es el día 2 o 3 del mes siguiente,
cuando vence el primer pago recurrente.

---

## Saldo compartido — VALIDADO (2026-08-05)

El saldo se verificó por tres caminos independientes después del fix del truncamiento, y
los tres coinciden:

1. **Cálculo en SQL puro**, sin pasar por PostgREST ni por el cliente — descarta que
   quede algún límite de filas escondido. Los saldos de ambos perfiles dan exactamente
   opuestos, como deben.
2. **Descomposición en subtotales crudos** (por pagador y por scope) con la aritmética
   hecha a mano. Esto valida la *fórmula*, no solo la plomería: reescribir la misma
   fórmula en SQL habría reproducido un error conceptual en vez de detectarlo.
3. **Prueba semántica contra la última liquidación** — el saldo actual se corresponde con
   los movimientos posteriores al último "Saldar deuda". Es la única de las tres que
   valida contra la realidad y no contra otra implementación.

También dio 0 el chequeo de movimientos en USD sin cotización disponible.

**Nota sobre el conteo:** durante la validación el total de movimientos `shared`/`loan`
pasó de 1029 a 1030. No fue un bug: el dueño reintrodujo un gasto de alquiler que había
borrado para probar el fix. Vale como recordatorio de que con dos usuarios activos la
base cambia entre mediciones — si un conteo no cierra, mirar `created_at` antes de
sospechar del código.

---

## Bug del saldo compartido — historial

Resuelto en cuatro partes, todas documentadas en DECISIONS.md. **La causa raíz del
síntoma reportado fue la cuarta** (truncamiento de PostgREST); las tres primeras eran
bugs reales pero distintos:
- **2026-08-04** — el saldo no se actualizaba: faltaba refetch al recuperar foco.
- **2026-08-05** — cron de cotizaciones roto: faltaba habilitar `pg_net`. Nunca había
  funcionado desde que se creó.
- **2026-08-05** — sin cotizaciones históricas: backfill de 28.543 filas desde
  ArgentinaDatos, y conversión por movimiento con la cotización de su fecha.
- **2026-08-05 (causa raíz)** — la query del saldo traía solo 1000 de 1029 movimientos
  compartidos, truncados en silencio por PostgREST. Los más nuevos nunca entraban en la
  suma. Arreglado con `fetchAllRows()` en las cinco queries no acotadas del proyecto.

Descartado durante la investigación, **no re-litigar**: no era React/remount, ni el
service worker, ni RLS. La fórmula del saldo que ignora `kind` es correcta tal como
está (se verificó con SQL que los 23 movimientos income shared/loan son todos
liquidaciones). El importador CSV no fue la causa, y su `paid_by` no es un bug
(ver DECISIONS.md).
