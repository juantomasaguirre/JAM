# DECISIONS.md — Registro de decisiones

> Decisiones ya tomadas, para no rediscutirlas en cada sesión. Si una se revierte,
> no borrar: agregar una nueva entrada que la supere y marcar la vieja como obsoleta.

---

### 2026-12-02 — Saldo inicial corregido: cuotas del mueble cargadas tarde
El 2026-12-02 se cargaron 4 cuotas `shared` del mueble (8 a 11, ago–nov 2026, $ 63.641
c/u, pagó Juanto) que habían quedado colgadas. Aparecían como "Cambios en meses cerrados"
por $ 127.282 (la mitad de las 4). **Decisión del dueño:** absorberlas en el saldo inicial
en vez de dejarlas para el primer cierre, para que la alerta no quede colgada. Era lo último
pendiente de cargar de esos meses.

Migración `20261202000001`: recalcula la fila de saldo inicial desde los movimientos (no se
escribe el número a mano). Saldo inicial "todo hasta nov 2026" pasa a **Juanto debe
$ 369.384,42** (antes 496.666,42); ajuste en 0. El total del saldo no cambió: ya las
contaba como ajuste. El mecanismo de cierres sigue igual: lo que se cargue tarde de
ahora en más vuelve a aparecer como ajuste y entra en el próximo cierre.

---

### 2026-12-01 — Saldo compartido por cierres mensuales
El saldo pasa a llevarse por mes: al terminar un mes, cualquiera de los dos lo cierra con
un botón y su saldo queda congelado; el total es la suma de los cierres más lo abierto.
**Motivo:** pedido del dueño, para que el saldo de meses pasados no pueda cambiar sin que
se vea. Se le aclaró que esto **no detecta errores de carga** (un gasto mal cargado queda
congelado mal): lo que da es (1) visibilidad de cambios hacia atrás y (2) la deuda fija
en pesos.

Decisiones del dueño:
- **Movimiento con fecha de un mes cerrado:** se permite; la diferencia aparece en el
  dashboard como "Cambios en meses cerrados" y entra en el próximo cierre. Descartados:
  bloquear (molesto, se carga tarde seguido) y reabrir el mes.
- **Cierre manual** con botón y confirmación, no automático: ellos saben cuándo está todo
  cargado. Olvidarse no rompe nada; el mes sigue abierto.
- **Arranque:** un único saldo inicial "todo hasta nov 2026" = Juanto debe $ 496.666,42,
  calculado de los propios movimientos (así el primer ajuste da exactamente cero; usar
  los 518.129,11 "correctos" habría mostrado un ajuste de 21k para siempre).
- **"Saldar deuda"** paga el total y queda como movimiento del mes en curso.
- **La deuda se maneja siempre en ARS.** El toggle USD solo muestra el equivalente al MEP
  de hoy, como referencia. "Saldar deuda" registra en ARS. Descartado: llevar saldos ARS
  y USD separados (duplica todo; casi no hay movimientos en USD).

Decisiones técnicas:
- **La cuenta la hace Postgres** (`balance_summary`, `close_balance_month`), con numeric
  exacto. El frontend solo muestra. Así la tarjeta y los cierres no pueden diferir.
- **Ningún cliente escribe `balance_closings`:** solo la función, que calcula el monto.
  Corregir un cierre es una migración.
- **Sin cotización, error en vez de número:** reemplaza el fallback `?? m.amount` del
  dashboard, que sumaba ARS y USD con un aviso.

Esto supera la "tensión conocida" de 2026-08-05 para el saldo: ya no se suman
cotizaciones de años distintos en un mismo número abierto, porque cada mes se congela en
pesos al cerrarse.

---

### 2026-12-01 — Revisión del saldo compartido cerrada: el saldo es correcto
El dueño sospechaba del saldo. Se revisó con 3 métodos independientes (2026-11-26) y
luego anclando en la última liquidación real. **Conclusión: la cuenta y los datos están
bien.** Saldo al 2026-12-01: Juanto le debe a Coni $ 496.666,42 (vista ARS).

- **Base verificada:** la liquidación del 2026-05-04 (Coni pagó 372.120,75) deja el saldo
  en exactamente $ 0,00 en pesos y U$S 0,00 en dólares, contando ese día todo salvo
  "Agip" y "Metrogas" (que quedaron para después; "Cuota mueble 5" sí entró).
- **Los `loan` mensuales de Coni por alquiler están bien** (lo confirmó el dueño). La
  sospecha anotada el 2026-11-26 en PENDIENTES quedó descartada.
- **Desde la liquidación:** casi toda la deuda se generó en mayo (pasaje de avión);
  de junio a noviembre los meses se compensan y cada uno cierra cerca de cero.

**Residuo de $ 21.462,69 — decisión del dueño: se ignora.** Los 8 préstamos en USD de
2023–2025 netean U$S 0,00 exacto, pero la app convierte cada uno al MEP de su fecha y
deja ese residuo a favor de Juanto en la vista ARS (contando bien, la deuda real es
$ 518.129,11). No se toca el código ni se carga un ajuste: es poca plata y no vuelve a
aparecer salvo que carguen préstamos nuevos en USD. Es la "tensión conocida" de la
entrada 2026-08-05; además, el supuesto de esa entrada de que "liquidan seguido" no se
cumplió (7 meses sin liquidar).

Los scripts de verificación no se guardan en el repo (tenían UUIDs de usuarios).

---

### 2026-11-26 — Migración a las API keys nuevas (publishable / secret)
Supabase retira `anon` y `service_role` en early 2027. Se migra en tres fases para que
la app no se corte nunca: las legacy y las nuevas conviven hasta que el dueño apaga las
legacy a mano al final (es reversible). Seguimiento en PENDIENTES.md.

Decisiones de la Fase A (backend):
- **Las funciones leen `SUPABASE_SECRET_KEYS['default']`**, vía helper compartido
  `supabase/functions/_shared/keys.ts`. `SUPABASE_SERVICE_ROLE_KEY` contiene la legacy y
  deja de servir al apagarla.
- **`verify_jwt = false` para `send-payment-reminders` y `backfill-fx-rates`, con
  validación de la secret key en código** (header `apikey`). Las keys nuevas no son JWT,
  así que el gateway no puede validarlas. Además, el `verify_jwt` de antes aceptaba
  la anon key pública: cualquiera podía disparar recordatorios o el backfill. Ahora
  responden 401 a la anon key (verificado).
- **`send-budget-alert` mantiene `verify_jwt`:** la llama el frontend con la sesión del
  usuario, que sigue siendo un JWT, y además valida al usuario en el código.
- **La config de `verify_jwt` vive en `config.toml`**, no solo en flags de deploy que no
  quedan escritos en ningún lado.
- **Fuera de alcance:** migrar a JWT signing keys (cómo se firman las sesiones). Es
  aparte y opcional; el retiro de las legacy no lo exige.

---

### 2026-11-26 — Recordatorios de pago rotos desde siempre; la clave pasa a Vault
El cron `send-payment-reminders-daily` recibía **401 Invalid JWT** en cada corrida. Lo
habían creado a mano (no estaba en ninguna migración) pegando la service_role key
*adentro* del placeholder: `Bearer <eyJ...SERVICE_ROLE_KEY>`. Los `< >` y el sufijo
dejaban el JWT inválido. Casi seguro nunca mandó una notificación.

Misma trampa que el `pg_net` de agosto: **`cron.job_run_details` dice `succeeded` aunque
la función falle**, porque `net.http_post()` solo encola el pedido. La respuesta real
está en `net._http_response`, que se borra a las pocas horas.

Decisión del dueño (opción A, contra la B de solo corregir el header): la clave vive en
**Supabase Vault** (`service_role_key`) y el cron la lee en cada corrida. **Motivo:** la
versión anterior guardaba la service_role en texto plano en `cron.job` y fuera de toda
migración. Ahora el cron está versionado (`20261126000001`) y el secreto cifrado. El
secreto se carga desde el dashboard, nunca en una migración, para que no llegue a git;
la migración falla con un mensaje claro si falta, en vez de crear un cron roto.

En la misma tanda:
- `fetch-fx-rates-daily`: timeout de pg_net de 5 s a 30 s (`20261126000002`). Solo
  limpia logs; la función ya escribía bien aunque pg_net registrara timeout.
- **Keepalive de GitHub Actions:** siempre daba verde por un `|| true`, y pegaba sin
  apikey (401). Ahora hace una query real por PostgREST con la anon key y usa `--fail`,
  así que si Supabase se cae o se pausa, el job se pone en rojo.

**Regla:** todo cron que llame a una Edge Function se verifica mirando el `status_code`
en `net._http_response`, no el `status` del cron.

---

### 2026-08-05 — CAUSA RAÍZ del bug del saldo compartido: truncamiento de PostgREST
**Este es el bug que se reportó originalmente el 2026-08-04.** El cron roto y la falta de
cotizaciones históricas eran bugs reales, pero no eran *este*.

`DashboardPage` traía los movimientos del saldo acumulado con
`.select(...).in('scope', ['shared','loan'])`, **sin paginar**. El hogar tiene 1029
movimientos `shared`/`loan` y PostgREST corta toda respuesta en `max_rows` (1000) y
**trunca sin devolver error**. Como la query no tenía `ORDER BY`, Postgres devolvía las
filas en orden físico — las más viejas primero — así que las ~29 más nuevas quedaban
sistemáticamente afuera de la suma.

Eso explica el síntoma exacto que se reportó: *"el saldo no cambia al agregar ni al
eliminar movimientos, ni con hard refresh"*. Todo lo cargado recientemente caía fuera de
la ventana. Se confirmó borrando un movimiento `shared` del 03/08: desapareció de la base
y el saldo no se movió **ni un centavo** — un cero exacto, no un error de redondeo.

Fix: helper `fetchAllRows()` en `src/lib/supabase.ts`, que pagina de a 1000 y **tira
error si una página falla** en vez de devolver un resultado corto. Se aplicó a las cinco
queries no acotadas que tenían la misma trampa:
- `DashboardPage` — saldo acumulado, en sus **tres** copias (montaje, refetch al recuperar
  foco, y post-liquidación). Las tres se unificaron en una sola función
  `fetchSharedMovements()`: tener tres copias fue justamente lo que permitió que una
  quedara desincronizada y perdiera `occurred_on`.
- `MovementsPage` — la planilla no mostraba los ~38 movimientos más viejos.
- `SettingsPage` — el export CSV cortaba en 1000 filas. Un export incompleto que *parece*
  completo es peor que uno que falla.

**Toda query paginada lleva `ORDER BY` determinístico.** Sin orden explícito, Postgres no
garantiza que la página 2 no repita o saltee filas de la página 1.

**Regla para el futuro:** cualquier query sobre una tabla que pueda crecer sin techo
(`movements`, `fx_rates`) va con `fetchAllRows()`. Un `.select()` pelado sobre una tabla
sin límite es un bug esperando a que la tabla pase las 1000 filas.

También se arregló el borrado de movimientos (`MovementFormPage`), que no verificaba nada:
un delete bloqueado por RLS devuelve éxito con cero filas y sin error, y el código navegaba
de vuelta como si hubiera funcionado. Ahora usa `.select()` y avisa si no borró nada. No
fue la causa de este bug, pero es la misma clase de falla silenciosa.

---

### 2026-08-05 — Importador CSV: `paid_by` es siempre quien importa, por diseño
`PENDIENTES.md` tenía anotado como bug que `ImportPage.tsx` asigna siempre
`paid_by = currentUserId`. **La nota estaba mal planteada.** El CSV está escrito desde
el punto de vista de quien importa (`mío` → individual, `nuestro` → shared 50/50,
`tuyo` → loan), así que en el uso normal — importar el resumen bancario propio — el
`paid_by` es correcto por construcción: todo lo que está en tu resumen lo pagaste vos.

La limitación real es más acotada: no hay forma de expresar "esto lo pagó la otra
persona". **Decisión del dueño: no se agrega la columna `pagado_por`** — nunca va a
importar gastos que no sean suyos; si algo lo pagó la otra persona, se carga a mano.
En su lugar se aclaró en la pantalla de importación que todo se registra como pagado
por quien importa. **Motivo:** agregar la columna es maquinaria y validación extra para
un caso de uso que el dueño descartó explícitamente.

---

### 2026-08-05 — Conversión histórica por movimiento, y qué pantallas NO la usan
Se implementó la regla `fx_rate(D, movement.occurred_on)` con carry-forward que
`DATA_MODEL.md` especificaba desde el principio pero que **no estaba implementada en
ninguna pantalla**. Helpers nuevos en `src/lib/fx.ts`: `buildRateLookup()` (búsqueda
binaria sobre la serie ordenada) y `fetchMepRates()`.

Qué usa cada pantalla, y por qué:
- **Cotización del día del movimiento:** saldo acumulado y vista mensual del
  `DashboardPage`, y `CategoryEvolutionPage`. Antes usaban, respectivamente, la última
  cotización y un promedio mensual.
- **Cotización de hoy (sin cambios, es lo correcto):** `FinancesPage`,
  `PortfolioAssetPage` y la alerta de presupuesto de `MovementFormPage`. Responden
  "cuánto vale esto ahora", no "cuánto valía cuando ocurrió".
- **Presupuestos:** son un techo mensual sin `occurred_on`, así que convierten con la
  cotización del último día del mes mostrado. Para el mes en curso esa fecha es futura
  y el carry-forward devuelve la de hoy.

**Trampa encontrada, importante para el futuro:** PostgREST corta toda respuesta en
`max_rows` (1000) y **trunca sin devolver error**. La serie MEP tiene ~2800 filas, así
que pedirla de una sola vez descartaba los años más viejos en silencio. `fetchMepRates()`
pagina explícitamente y **tira error si una página falla** en vez de devolver una serie
corta: un read parcial es indistinguible de "no hay cotización para esas fechas".

**Aviso en la UI:** cuando un movimiento no tiene cotización para su fecha, el código
cae a `?? m.amount` y suma sin convertir. Eso se mantiene (no se oculta el número), pero
ahora las tres pantallas muestran una advertencia diciendo cuántos movimientos están en
esa situación y que el total mezcla ARS y USD. Con el backfill hecho no se dispara con
los datos actuales; es red de seguridad para cuando el cron falle o aparezca un
movimiento anterior a 2018.

**Tensión conocida, aceptada:** el saldo compartido responde "cuánto te debo hoy", y
convertir con cotizaciones históricas hace que un gasto de 2020 y uno de 2026 se sumen
en unidades distintas. Es lo correcto contablemente y es lo que pidió el dueño. En la
práctica pesa poco porque liquidan seguido con "Saldar deuda", así que el saldo abierto
abarca días o semanas, no años.

Se eliminó `getMonthlyAvgMep()`: sin llamadores tras el cambio.

---

### 2026-08-05 — Backfill histórico de `fx_rates` desde ArgentinaDatos
Se hizo el backfill que `DATA_MODEL.md` dejaba previsto como "opcional": **28.543 filas**,
las 7 cotizaciones completas desde el inicio de cada serie hasta 2026-08-04. Implementado
como Edge Function `backfill-fx-rates`, invocada a mano una vez y guardada en el repo por
si hace falta repetirla.

Decisiones tomadas:
- **Las 7 cotizaciones, no solo MEP.** La app usa MEP fijo (decisión 2026-06-09), pero el
  cron diario ya guarda las 7 y traer el histórico completo cuesta ~3 MB contra 500 MB de
  free tier. Así la tabla queda internamente consistente y no hay que volver a esto.
- **Nunca pisa lo existente** (`ignoreDuplicates`). Las filas que ya había escrito DolarAPI
  quedaron intactas — se verificó: cada tipo insertó exactamente 3 menos de las que trajo,
  que son 2026-06-09, 06-10 y 08-04. La función es idempotente.
- **Función aparte, no se tocó `fetch-fx-rates`.** ArgentinaDatos viene un día atrasado;
  DolarAPI da el valor de hoy en tiempo real. Son dos trabajos distintos y mezclarlos
  degradaría el cron diario.
- **Deployada CON verificación de JWT** (a diferencia de `fetch-fx-rates`, que es
  `--no-verify-jwt` porque la llama el cron). No necesita ser pública.

**Corrección a `DATA_MODEL.md`:** el dominio anotado era `api.argentinedatos.com` (con "e"),
que no resuelve. El correcto es `api.argentinadatos.com`.

**Resultado:** todos los movimientos del hogar tienen cotización real disponible (ARS desde
2020-05-01, USD desde 2023-12-06; MEP arranca en 2018-10-29). Falta un único día en toda la
serie MEP, el 2026-08-01, que el carry-forward cubre. **Motivo:** sin esto, cualquier vista
histórica anterior a junio 2026 no tenía con qué convertir y caía en un fallback silencioso
que sumaba pesos y dólares como si fueran la misma unidad.

---

### 2026-08-05 — Cron de cotizaciones arreglado: faltaba habilitar `pg_net`
El job `fetch-fx-rates-daily` nunca funcionó. No "dejó de andar": falló todos los días
desde que se creó (2026-06-09) con `ERROR: schema "net" does not exist`. La migración
`20260609000003_schedule_fx_rates_cron.sql` programa el job con un comando que llama a
`net.http_post()`, función que provee la extensión **`pg_net`** — que nunca se habilitó
en la base. Como `cron.schedule()` guarda el comando como texto plano y no lo valida,
el job se creó igual, quedó `active = true` y corrió puntual a las 11:00 UTC durante dos
meses, fallando siempre. Las únicas filas que había en `fx_rates` (2026-06-09 y 06-10)
eran de invocaciones manuales de la Fase 1.

Fix: migración `20260805000001_enable_pg_net.sql` con `create extension if not exists
pg_net;`. No hubo que tocar el job: ya existía, estaba activo y su comando era correcto.
Verificado end-to-end acelerando temporalmente el schedule a `* * * * *`: tres corridas
`succeeded` consecutivas escribiendo en `fx_rates`, y schedule restaurado a `0 11 * * *`.

Detalle para el futuro: `pg_net` queda registrada con `extnamespace = public`, pero su
script interno crea el schema `net` y ahí viven las funciones. Que `pg_extension` diga
`public` es cosmético y no requiere ajustar el comando del cron.

**Motivo / lección:** un cron programado no es un cron que anda. `cron.schedule()` no
valida nada, así que el job puede existir y estar activo mientras falla en silencio —
no hay ninguna señal en la UI de Supabase. Toda migración que programe un job debe
habilitar sus extensiones en la misma migración, y toda tarea programada nueva se
verifica mirando `cron.job_run_details`, no asumiendo que porque está en `cron.job`
funciona.

---

### 2026-08-04 — Saldo compartido del dashboard se refresca al recuperar foco
Bug: la tarjeta "Saldo compartido" (`DashboardPage.tsx`) se cargaba una sola vez al
montar el componente y no tenía ningún otro disparador (sin realtime, sin polling). Si
un movimiento shared/loan se agregaba o borraba desde otra pestaña o desde el otro
dispositivo mientras el Dashboard seguía abierto, el número quedaba congelado hasta que
esa pantalla se desmontaba y volvía a montarse. Fix: se agregó un `useEffect` que vuelve
a pedir los movimientos shared/loan cuando la pestaña/ventana recupera el foco (eventos
`focus` y `visibilitychange`), además del fetch original al montar. **Motivo:** con dos
usuarios en dispositivos distintos, tener la pestaña abierta mientras el otro carga o
borra algo es el escenario normal de uso, no un caso raro — el fetch único al montar no
alcanza.

**Hallazgo relacionado, no resuelto:** en la misma función, si falta la cotización MEP
del día, `convert()` devuelve `null` y el código cae a `?? m.amount`, usando el monto
sin convertir y mezclando pesos y dólares en la suma sin avisar. Pendiente de arreglar.

---

### 2026-08-04 — Filtro por usuario en la planilla de movimientos
Se agregó un filtro "Todos / [usuario A] / [usuario B]" en el panel de filtros de
`MovementsPage.tsx`. Regla de atribución: en movimientos `individual` se filtra por
`owner_id` (no tienen `paid_by`); en `shared` y `loan` se filtra por `paid_by`. Así,
filtrar por una persona muestra todo lo suyo (individual) más todo lo que esa persona
pagó (shared/loan). **Motivo:** decisión del dueño — quería poder ver de un vistazo los
movimientos cargados/pagados por cada usuario.

---

### 2026-07-27 — Monto total vs. monto subjetivo en la planilla de movimientos
La planilla de movimientos (`MovementsPage.tsx`) ahora muestra dos montos por
movimiento compartido/préstamo: el **monto total** (el monto real del movimiento, en
gris chico) y el **monto subjetivo** (cuánto le afecta a cada usuario según quién pagó,
en verde/rojo, en la posición donde antes iba el monto único). Nombres oficiales fijados
en `docs/DATA_MODEL.md`. Aplica a `shared` y `loan`; en `individual` no cambia nada
(ambos montos coinciden). Para ingresos compartidos se usa la misma fórmula que ya usa
el saldo del dashboard (ignora `kind`, solo mira `paid_by`), para mantener consistencia
entre pantallas. **Motivo:** decisión del dueño — quería ver de un vistazo cuánto le
afecta realmente un gasto compartido, no solo el total.

---

### 2026-06-10 — Fase 1 cerrada
Todos los criterios de éxito del PRD verificados: auth funcionando, aislamiento de
privacidad confirmado, saldo compartido correcto, importación CSV operativa, y dashboard
mostrando correctamente ARS/USD con MEP (~$1459 venta al cierre). Edge Function
`fetch-fx-rates` deployada y cron corriendo desde 2026-06-09.

---

### 2026-06-10 — Gestión de categorías: solo desde dev side, sin UI en el MVP
Las categorías se crean y modifican únicamente vía seed/migraciones por el desarrollador.
No se construye UI de alta/baja/edición de categorías para el usuario final. **Motivo:**
decisión del dueño; el catálogo de categorías es estable y no justifica UI extra en el MVP.
Si se necesita agregar una categoría, se hace desde dev side con una migración o seed.

---

### 2026-06-09 — Toggle de tipo de dólar descartado; MEP fijo en todo el MVP
El dashboard usa MEP como único tipo de cambio para conversión ARS/USD. No se construye
el toggle oficial/blue/MEP/CCL. **Motivo:** decisión ejecutiva del dueño; complejidad
de UI vs valor marginal bajo para dos usuarios con el mismo contexto de referencia.
El criterio 5 del PRD fue actualizado en consecuencia.

---

### 2026-06-09 — [ACTUALIZA la de abajo] Deploy migrado a Cloudflare Pages
Se abandonó Netlify y se migró a Cloudflare Pages. URL: `jam-f7u.pages.dev`, conectado
al repo `juantomasaguirre/JAM`, redeploy automático en cada push a main.
**Motivo:** free tier más generoso que Netlify.

### 2026-06-05 — Stack: web app (PWA) + Supabase + Cloudflare Pages
Una sola base de código React que corre en navegador de celu y PC, instalable como
PWA. Backend gestionado en Supabase. **Motivo:** funciona en ambos dispositivos sin
apps nativas ni app stores; free tier; menos superficie de mantenimiento.

### 2026-06-05 — Hosting gestionado, NO en la PC propia
Se descartó hostear en la computadora del dueño. **Motivo:** requeriría la PC prendida
24/7, exponer la red doméstica a internet (riesgo real) o túneles, y volver al dueño
sysadmin. Es más trabajo y *menos* seguro que un free tier bien configurado, no menos.

### 2026-06-05 — Sin cifrado end-to-end en el MVP
HTTPS (en tránsito) y cifrado en reposo del proveedor: sí. E2E (que ni el proveedor
pueda leer): no. **Motivo:** rompe reportes/agregaciones del lado del servidor y suma
mucha complejidad; overkill para dos usuarios de confianza. El riesgo real a cuidar es
la configuración de RLS y no filtrar claves, no que hackeen al proveedor.

### 2026-06-05 — Privacidad real entre los dos usuarios
Cada uno ve solo sus movimientos individuales + los compartidos. **Motivo:** decisión
explícita del dueño (eligió privacidad sobre la opción más simple de "ver todo").
Es un requisito duro, no opcional.

### 2026-06-05 — [OBSOLETA, ver 2026-06-06] Gastos compartidos con pagador + división editable
Se había planteado `paid_by` + tabla `movement_splits` (default 50/50, editable).
**Superada por la decisión del 2026-06-06:** el dueño confirmó que la división es
siempre 50/50, así que se eliminó la tabla de splits.

### 2026-06-06 — Split compartido 50/50 hardcodeado, sin tabla de splits
Todo gasto compartido se divide 50/50, fijo. NO existe tabla `movement_splits`: la
división se deriva en el cálculo a partir de `paid_by` y `amount`. El dashboard muestra
el saldo neto entre los dos (quién le debe a quién). **Motivo:** el dueño confirmó que
la división es siempre 50/50 sin excepción. Con dos personas y división fija, una tabla
de splits es maquinaria innecesaria: menos código, menos validaciones, menos superficie
de error (relevante porque el dueño no programa). Si alguna vez hace falta una división
desigual, se agrega la tabla con una migración trivial; no antes.

### 2026-06-06 — Control de versiones: GitHub (ya en uso)
El dueño ya maneja Git/GitHub con Claude Code. No es bloqueante para Fase 0. Aplica la
regla del CLAUDE.md: commits chicos y atómicos, cerrar fases en puntos que funcionen.

### 2026-06-05 — Monedas: solo ARS y USD
Gastos siempre en ARS; ingresos (sueldo) pueden ser en USD. **Motivo:** alcance real
del dueño. No agregar más monedas sin pedido explícito.

### 2026-06-05 — Conversión: valor histórico por fecha del movimiento
Cada movimiento se guarda en su moneda original; la conversión se hace al mostrar,
usando la cotización del día del movimiento (no la de hoy). Con carry-forward para
fechas sin cotización. **Motivo:** correcto contablemente; un gasto de enero debe verse
en su valor USD de enero.

### 2026-06-05 — Toggle de tipo de dólar; default MEP
El dashboard permite elegir qué dólar usar para convertir (oficial/blue/MEP/CCL/...).
Default MEP. **Motivo:** el dueño prefiere MEP como referencia hoy; el blue no siempre
es la referencia correcta.

### 2026-06-05 — Fuente de cotizaciones: DolarAPI + cron diario
`GET https://dolarapi.com/v1/dolares` (gratis, sin key). Como solo da el valor actual,
un Edge Function programado corre 1 vez/día y arma la serie histórica en `fx_rates`
hacia adelante. **Motivo:** gratis, cubre todos los tipos de dólar, sin auth.

### 2026-06-05 — Import: empezar por carga manual + CSV; parsing de bancos a Fase 3
Bancos de interés: Galicia, Santander, Mercado Pago. **Motivo:** el parsing de
extractos/resúmenes argentinos es frágil e inconsistente; meterlo en el MVP estanca el
proyecto. Se difiere.

### 2026-06-05 — Sin skills.md custom por ahora
No se crean skills custom de Claude Code todavía. **Motivo:** optimización prematura;
no hay aún tareas repetitivas identificadas que justifiquen encapsular. Se reconsidera
cuando aparezca una (ej. un parser de banco que se repita).

### 2026-06-05 — Costo objetivo: $0 (free tiers)
Todo dentro de free tiers. Si algo va a requerir pago, avisar y decidir antes.
