# PENDIENTES.md — Trabajo en curso (retomar acá)

> Estado de investigaciones/tareas abiertas entre sesiones. Distinto de BACKLOG.md
> (ideas futuras sin compromiso) y DECISIONS.md (decisiones ya cerradas). Cuando un
> pendiente se resuelve, se borra de acá y si generó una decisión relevante se anota
> en DECISIONS.md.

---

## ⚠️ PRIORIDAD 1 — Saldo compartido: la cuenta está bien, los DATOS a revisar (2026-11-26)

El dueño sentía que el saldo estaba mal. Se verificó con 3 métodos independientes y
**los tres coinciden: Juanto le debe a Coni $ 1.722.088,92** (vista ARS). Los scripts
de verificación no se guardan en el repo (decisión del dueño: tenían UUIDs de usuarios).
El dueño todavía no descarta errores en el saldo: **la revisión sigue abierta.**

1. **Código real de la app** (`fx.ts` + bloque de `DashboardPage.tsx` leídos del disco)
   con los datos que ve cada usuario vía RLS (impersonando con `request.jwt.claims`).
   Ambos ven 1190 filas; saldos exactamente opuestos.
2. **Partida doble en SQL** (puso vs. le tocaba), numeric exacto, lookup de cotización
   propio. Igual al centavo; la suma de ambos saldos da 0.
3. **Anclado en la última liquidación real (2026-05-04)**: post-ancla da −1.724.854,12,
   + resto de 2.765,19 que quedó sin cerrar ese día = −1.722.088,93 (centavo de redondeo).

**Conclusión: la aritmética está bien. Lo que probablemente "suena mal" son datos
cargados.** El dueño cerró sin leer el informe: **retomar explicándoselo** y pedirle que
revise con Coni:

- **4 alquileres cargados como `loan` por Coni** (100% a cargo de Juanto): 04/08
  632.525 "Préstamo alquiler", 03/09 829.341, 05/10 578.091, 05/11 838.327 (total
  2.878.284 = 93% de los préstamos de Coni). En **sep y oct Juanto TAMBIÉN cargó
  alquiler+expensas como `shared`** (1.595.041 y 1.092.541). ¿Préstamo real, debería ser
  compartido, o duplicado? Si los 4 fueran `shared`, el saldo bajaría a ~282.947.
- **Julio:** "Alquiler" 566.250 (Juanto) y "Alquiler ok" 566.250 (Coni), ambos `shared`.
  Se cancelan entre sí; si es un mismo pago duplicado, el saldo está mal en 283.125.
- **No liquidan desde 2026-05-04** (nadie usó "Saldar deuda" en la app). Contradice el
  supuesto de DECISIONS 2026-08-05 ("liquidan seguido"): con 7 meses abiertos, la vista
  USD (U$S 1.056,65 ≈ $1.630/USD, promedio histórico) difiere mucho de convertir a MEP de
  hoy. **Liquidar mirando ARS.**
- Contexto: las liquidaciones anteriores a 2026-05 (import histórico de otra app,
  descripciones "constanzacriado pagó Juan T.") no dejan el saldo en cero — la otra app
  probablemente llevaba ARS y USD por separado. No afecta si se ancla en mayo 2026.

Próximos pasos posibles (requieren OK): corregir los movimientos que el dueño indique,
dejar los scripts en el repo, registrar en DECISIONS.

---

## Migrar a las API keys nuevas de Supabase — ANTES de "early 2027"

El dashboard avisa: *"Legacy API keys will be retired in early 2027"*. Plan y motivos
en DECISIONS.md (2026-11-26).

- [x] **Fase A — backend.** Las 4 Edge Functions usan `SUPABASE_SECRET_KEYS`; el cron de
  recordatorios manda la secret key (Vault `secret_api_key`) en el header `apikey`.
- [x] **Fase B — frontend.** `VITE_SUPABASE_ANON_KEY` → `VITE_SUPABASE_PUBLISHABLE_KEY`
  en `src/lib/supabase.ts`, `.env`, `.env.production`, `.env.example` y el keepalive.
  Probado directo en producción por decisión del dueño (sin prueba local): **anda**
  (confirmado 2026-11-26). Pendiente del dueño: revisar si Cloudflare Pages tiene
  `VITE_SUPABASE_ANON_KEY` seteada y borrarla.
- [ ] **Fase C — apagar legacy.** Después de unos días OK (y del recordatorio del 2/12):
  abrir la PWA en los dos celulares para que no quede un bundle viejo en caché,
  desactivar las legacy en el dashboard (reversible) y borrar de Vault el secreto
  `service_role_key`.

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
