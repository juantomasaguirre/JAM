# DECISIONS.md — Registro de decisiones

> Decisiones ya tomadas, para no rediscutirlas en cada sesión. Si una se revierte,
> no borrar: agregar una nueva entrada que la supere y marcar la vieja como obsoleta.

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
