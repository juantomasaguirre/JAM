# PENDIENTES.md — Trabajo en curso (retomar acá)

> Estado de investigaciones/tareas abiertas entre sesiones. Distinto de BACKLOG.md
> (ideas futuras sin compromiso) y DECISIONS.md (decisiones ya cerradas). Cuando un
> pendiente se resuelve, se borra de acá y si generó una decisión relevante se anota
> en DECISIONS.md.

---

## Verificación abierta (2026-08-05)

Todo el trabajo del bug del saldo compartido está hecho, validado y documentado en
DECISIONS.md. Queda una sola cosa por confirmar, no bloqueante:

**Que el cron corra solo.** El 2026-08-05 se arregló (`pg_net`) y se verificó acelerando
el schedule a cada minuto, pero todavía no corrió una vez en su horario normal
(11:00 UTC / 8 AM Buenos Aires). Chequear:

```sql
select status, return_message, start_time
from cron.job_run_details
where jobid = 1
order by start_time desc
limit 5;
```

Se espera `succeeded` el 2026-08-06 a las 11:00 UTC. Si volvió a fallar, el mensaje de
error dice por qué; si el job desapareció, revisar `cron.job`.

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
