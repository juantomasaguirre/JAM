# PENDIENTES.md — Trabajo en curso (retomar acá)

> Estado de investigaciones/tareas abiertas entre sesiones. Distinto de BACKLOG.md
> (ideas futuras sin compromiso) y DECISIONS.md (decisiones ya cerradas). Cuando un
> pendiente se resuelve, se borra de acá y si generó una decisión relevante se anota
> en DECISIONS.md.

---

## Verificaciones abiertas (2026-08-05)

Todo el trabajo del bug del saldo compartido está hecho y documentado en DECISIONS.md.
Quedan dos cosas por confirmar, ninguna bloqueante:

1. **Que el cron corra solo.** El 2026-08-05 se arregló (`pg_net`) y se verificó
   acelerando el schedule a cada minuto, pero todavía no corrió una vez en su horario
   normal (11:00 UTC / 8 AM Buenos Aires). Chequear:
   ```sql
   select status, return_message, start_time
   from cron.job_run_details
   where jobid = 1
   order by start_time desc
   limit 5;
   ```
   Se espera `succeeded` el 2026-08-06 a las 11:00 UTC.

2. **Que el saldo compartido dé bien.** Se encontró y arregló la causa raíz real (el
   truncamiento de PostgREST en 1000 filas — ver DECISIONS.md), pero el dueño todavía no
   confirmó los números con el fix deployado. La prueba concreta: borrar o agregar un
   movimiento `shared` reciente y ver que el saldo se mueva. Antes del fix no se movía ni
   un centavo.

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
