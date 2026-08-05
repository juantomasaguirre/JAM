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

2. **Que el saldo compartido dé bien.** La conversión histórica se deployó pero el
   dueño todavía no confirmó los números en la app. Qué mirar: en ARS el saldo casi no
   debería moverse (solo 9 movimientos en USD en toda la base); con el toggle en USD sí
   debería cambiar bastante en meses viejos. Si en ARS cambian totales de meses que solo
   tienen gastos en pesos, hay un bug.

---

## Bug del saldo compartido — historial

Resuelto en tres partes, todas documentadas en DECISIONS.md:
- **2026-08-04** — el saldo no se actualizaba: faltaba refetch al recuperar foco.
- **2026-08-05** — cron de cotizaciones roto: faltaba habilitar `pg_net`. Nunca había
  funcionado desde que se creó.
- **2026-08-05** — sin cotizaciones históricas: backfill de 28.543 filas desde
  ArgentinaDatos, y conversión por movimiento con la cotización de su fecha.

Descartado durante la investigación, **no re-litigar**: no era React/remount, ni el
service worker, ni RLS. La fórmula del saldo que ignora `kind` es correcta tal como
está (se verificó con SQL que los 23 movimientos income shared/loan son todos
liquidaciones). El importador CSV no fue la causa, y su `paid_by` no es un bug
(ver DECISIONS.md).
