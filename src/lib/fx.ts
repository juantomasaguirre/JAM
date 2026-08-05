import { supabase } from './supabase'

export type FxRate = { rate_date: string; sell: number | null }

const PAGE_SIZE = 1000

// PostgREST caps every response at max_rows (1000) and truncates without erroring,
// so the series has to be paged through explicitly. The MEP series is ~2800 rows and
// grows by one a day: asking for it in one shot would silently drop the oldest years.
export async function fetchMepRates(): Promise<FxRate[]> {
  const all: FxRate[] = []

  for (let page = 0; ; page++) {
    const { data, error } = await supabase
      .from('fx_rates')
      .select('rate_date, sell')
      .eq('dollar_type', 'mep')
      .order('rate_date', { ascending: true })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)

    // Throw rather than return a partial series: a short read here would look
    // exactly like "no rate for those dates" and quietly skew every total.
    if (error) throw error
    if (!data || data.length === 0) break

    all.push(...data)
    if (data.length < PAGE_SIZE) break
  }

  return all
}

// Returns a lookup implementing the fx_rate() rule from docs/DATA_MODEL.md:
// exact date, else the most recent earlier one (carry-forward), else null —
// never an invented value. Binary search, so calling it per movement is cheap.
export function buildRateLookup(rates: FxRate[]): (date: string) => number | null {
  const series = rates
    .filter((r): r is { rate_date: string; sell: number } => r.sell !== null)
    .sort((a, b) => a.rate_date.localeCompare(b.rate_date))

  // ISO dates (YYYY-MM-DD) sort and compare correctly as plain strings.
  return (date: string) => {
    let lo = 0
    let hi = series.length - 1
    let rate: number | null = null

    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (series[mid].rate_date <= date) {
        rate = series[mid].sell
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }

    return rate
  }
}

export function convert(
  amount: number,
  from: 'ARS' | 'USD',
  to: 'ARS' | 'USD',
  rate: number | null,
): number | null {
  if (from === to) return amount
  if (rate === null) return null
  return from === 'ARS' ? amount / rate : amount * rate
}

export function formatAmount(amount: number, currency: 'ARS' | 'USD'): string {
  const num = new Intl.NumberFormat('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount))
  return currency === 'ARS' ? `$ ${num}` : `U$S ${num}`
}

export function lastDayOfMonth(year: number, month: number): string {
  const d = new Date(year, month, 0)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
