import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getSecretKey, hasSecretKey } from '../_shared/keys.ts'

// One-off backfill of historical exchange rates from ArgentinaDatos.
//
// The daily fetch-fx-rates cron builds the series forward from DolarAPI, which only
// exposes the current value. This fills everything that happened before the cron
// existed (and any gap it left behind). Safe to re-run: it never overwrites.

// ArgentinaDatos reuses DolarAPI's "casa" naming, so the same mapping serves both.
const CASA_MAP: Record<string, string> = {
  oficial:        'oficial',
  blue:           'blue',
  bolsa:          'mep',
  contadoconliqui:'ccl',
  mayorista:      'mayorista',
  tarjeta:        'tarjeta',
  cripto:         'cripto',
}

const BASE = 'https://api.argentinadatos.com/v1/cotizaciones/dolares'
const BATCH_SIZE = 1000

type Quote = { casa: string; compra: number | null; venta: number | null; fecha: string }

Deno.serve(async (req) => {
  if (!hasSecretKey(req)) return new Response('Unauthorized', { status: 401 })

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    getSecretKey(),
  )

  // Optional {"casas": ["bolsa", ...]} body narrows the run, so a single type can be
  // retried on its own if a full pass ever hits the Edge Function time limit.
  let casas = Object.keys(CASA_MAP)
  try {
    const body = await req.json()
    if (Array.isArray(body?.casas) && body.casas.length > 0) casas = body.casas
  } catch {
    // no body: backfill every type
  }

  const report: Record<string, unknown> = {}
  let failed = false

  for (const casa of casas) {
    if (!CASA_MAP[casa]) {
      report[casa] = { error: 'unknown casa' }
      failed = true
      continue
    }

    const res = await fetch(`${BASE}/${casa}`)
    if (!res.ok) {
      report[casa] = { error: `ArgentinaDatos ${res.status}` }
      failed = true
      continue
    }

    const rows = (await res.json() as Quote[])
      .filter((q) => q.fecha && (q.compra !== null || q.venta !== null))
      .map((q) => ({
        rate_date:   q.fecha,
        dollar_type: CASA_MAP[casa],
        buy:         q.compra,
        sell:        q.venta,
        source:      'argentinadatos',
      }))

    let inserted = 0
    let error: string | null = null

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      // ignoreDuplicates keeps whatever the daily DolarAPI cron already wrote:
      // this fills gaps, it never overwrites an existing rate.
      const { data, error: err } = await supabase
        .from('fx_rates')
        .upsert(rows.slice(i, i + BATCH_SIZE), {
          onConflict: 'rate_date,dollar_type',
          ignoreDuplicates: true,
        })
        .select('id')

      if (err) {
        error = err.message
        failed = true
        break
      }
      inserted += data?.length ?? 0
    }

    report[casa] = error
      ? { error, inserted }
      : {
          dollar_type: CASA_MAP[casa],
          fetched:     rows.length,
          inserted,
          from:        rows[0]?.rate_date ?? null,
          to:          rows[rows.length - 1]?.rate_date ?? null,
        }
  }

  return new Response(JSON.stringify({ ok: !failed, report }, null, 2), {
    status: failed ? 500 : 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
