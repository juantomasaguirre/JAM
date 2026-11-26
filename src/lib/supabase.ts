import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string

export const supabase = createClient(supabaseUrl, supabasePublishableKey)

export const PAGE_SIZE = 1000

// Rows come back untyped and the caller declares the shape via T. PostgREST types an
// embedded `categories(name)` as an array while the app models it as an object, so a
// precise signature would just push an `as unknown as` cast to every call site.
type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

// PostgREST caps every response at max_rows (1000) and truncates WITHOUT erroring,
// so any query that can return more rows than that silently loses the rest. Use this
// for every unbounded query — it pages until the source runs out.
//
// The query must carry a deterministic .order(): without one Postgres makes no
// promise that page 2 won't repeat or skip rows from page 1.
export async function fetchAllRows<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const all: T[] = []

  for (let i = 0; ; i++) {
    const { data, error } = await page(i * PAGE_SIZE, i * PAGE_SIZE + PAGE_SIZE - 1)

    // Throw instead of returning what we have: a short read is indistinguishable
    // from "there were only this many rows", which is how this bug hid for months.
    if (error) throw error
    if (!data || data.length === 0) break

    all.push(...(data as T[]))
    if (data.length < PAGE_SIZE) break
  }

  return all
}
