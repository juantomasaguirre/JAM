import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import { supabase } from '../lib/supabase'
import { convert, formatAmount, lastDayOfMonth, fetchMepRates, buildRateLookup, type FxRate } from '../lib/fx'
import { getCategoryColor } from '../lib/categoryColors'
import NavBar from '../components/NavBar'
import BottomNav from '../components/BottomNav'

interface Movement {
  id: string
  kind: 'expense' | 'income'
  scope: 'individual' | 'shared' | 'loan'
  amount: number
  currency: 'ARS' | 'USD'
  occurred_on: string
  paid_by: string | null
  category_id: string | null
  categories: { name: string } | null
}

// All amounts in ARS, from the current user's point of view (positive = they are owed).
interface BalanceSummary {
  closed_total: number
  adjustments: number
  open_total: number
  total: number
  last_closed_month: string
  next_month_to_close: string
  can_close: boolean
}

interface BalanceClosing {
  id: string
  month: string
  is_opening: boolean
  debtor_id: string | null
  amount_ars: number
}

interface SharedBalance {
  summary: BalanceSummary
  closings: BalanceClosing[]
}

// Single definition on purpose: the balance reloads on mount, on tab focus and after
// settling or closing a month. The arithmetic lives in the database
// (balance_summary / close_balance_month) so the frozen closings and what the screen
// shows can never drift apart.
async function fetchSharedBalance(): Promise<SharedBalance> {
  const [summaryResult, closingsResult] = await Promise.all([
    supabase.rpc('balance_summary'),
    supabase
      .from('balance_closings')
      .select('id, month, is_opening, debtor_id, amount_ars')
      .order('month', { ascending: false }),
  ])
  if (summaryResult.error) throw summaryResult.error
  if (closingsResult.error) throw closingsResult.error
  const s = (summaryResult.data as BalanceSummary[])[0]
  return {
    summary: {
      ...s,
      closed_total: Number(s.closed_total),
      adjustments: Number(s.adjustments),
      open_total: Number(s.open_total),
      total: Number(s.total),
    },
    closings: (closingsResult.data as BalanceClosing[]).map((c) => ({ ...c, amount_ars: Number(c.amount_ars) })),
  }
}

interface Profile {
  id: string
  display_name: string
}

const MONTH_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

// '2026-12-01' → 'Dic 2026'
function monthLabel(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number)
  return `${MONTH_NAMES[m - 1]} ${y}`
}

function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function generateMonthOptions(): { year: number; month: number; label: string }[] {
  const options: { year: number; month: number; label: string }[] = []
  const now = new Date()
  let y = now.getFullYear()
  let m = now.getMonth() + 1
  while (y > 2025 || (y === 2025 && m >= 1)) {
    options.push({ year: y, month: m, label: `${MONTH_NAMES[m - 1]} ${y}` })
    m--
    if (m < 1) { m = 12; y-- }
  }
  return options
}

const MONTH_OPTIONS = generateMonthOptions()

export default function DashboardPage() {
  const navigate = useNavigate()
  const now = new Date()

  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [displayCurrency, setDisplayCurrency] = useState<'ARS' | 'USD'>('ARS')
  const [chartType, setChartType] = useState<'bar' | 'pie'>('bar')
  const [excludedCategories, setExcludedCategories] = useState<Set<string>>(new Set())
  const [scopeFilter, setScopeFilter] = useState<'mine' | 'shared' | 'all'>('all')

  function toggleCategory(name: string) {
    setExcludedCategories(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  // Monthly data
  const [movements, setMovements] = useState<Movement[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)

  // Shared balance (reloaded on focus, after settling and after closing a month)
  const [sharedBalance, setSharedBalance] = useState<SharedBalance | null>(null)
  const [balanceError, setBalanceError] = useState('')
  const [closingMonth, setClosingMonth] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [mepRates, setMepRates] = useState<FxRate[]>([])
  const [liquidacionesIds, setLiquidacionesIds] = useState<{ expense: string | null; income: string | null }>({ expense: null, income: null })
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [currentUserId, setCurrentUserId] = useState('')
  const [householdId, setHouseholdId] = useState('')
  const [allLoading, setAllLoading] = useState(true)
  const [settling, setSettling] = useState(false)
  const [settleError, setSettleError] = useState('')
  const [activeDebtCount, setActiveDebtCount] = useState(0)
  const [dashInstallments, setDashInstallments] = useState<{ installment_amount: number; currency: string; installment_count: number; first_due_date: string }[]>([])
  const [dashInvestments, setDashInvestments] = useState<{ current_value: number; currency: string }[]>([])
  const [budgetByCatId, setBudgetByCatId] = useState<Map<string, number>>(new Map())

  const loadBalance = useCallback(async () => {
    try {
      setSharedBalance(await fetchSharedBalance())
      setBalanceError('')
    } catch (err) {
      console.error('Shared balance load failed', err)
      // The database refuses to compute with a missing rate; show its reason as-is.
      setBalanceError((err as { message?: string }).message ?? 'No se pudo calcular el saldo.')
    }
  }, [])

  useEffect(() => {
    loadBalance()
  }, [loadBalance])

  useEffect(() => {
    async function loadAccumulated() {
      const [rates, catsResult, profilesResult, userResult, debtsResult, installmentsResult, investmentsResult, budgetsResult] = await Promise.all([
        // Whole MEP series, not just the latest rate: every movement converts with
        // the rate of its own occurred_on. Also serves the monthly view below.
        fetchMepRates(),
        supabase
          .from('categories')
          .select('id, kind')
          .eq('name', 'Liquidaciones'),
        supabase.from('profiles').select('id, display_name, household_id'),
        supabase.auth.getUser(),
        supabase.from('debts').select('id').gt('pending_amount', 0),
        supabase.from('installment_plans').select('installment_amount, currency, installment_count, first_due_date'),
        supabase.from('investments').select('current_value, currency').eq('is_active', true),
        supabase.from('category_budgets').select('category_id, monthly_limit'),
      ])

      setMepRates(rates)

      const expCat = catsResult.data?.find((c: { kind: string }) => c.kind === 'expense')
      const incCat = catsResult.data?.find((c: { kind: string }) => c.kind === 'income')
      setLiquidacionesIds({ expense: expCat?.id ?? null, income: incCat?.id ?? null })

      const uid = userResult.data.user?.id ?? ''
      if (profilesResult.data) {
        setProfiles(profilesResult.data.map(({ id, display_name }: { id: string; display_name: string }) => ({ id, display_name })))
        const me = (profilesResult.data as { id: string; household_id: string }[]).find((p) => p.id === uid)
        if (me) setHouseholdId(me.household_id)
      }
      setCurrentUserId(uid)
      setActiveDebtCount(debtsResult.data?.length ?? 0)
      setDashInstallments(installmentsResult.data ?? [])
      setDashInvestments(investmentsResult.data ?? [])
      const budgetMap = new Map<string, number>()
      for (const b of (budgetsResult.data ?? []) as { category_id: string; monthly_limit: number }[]) {
        budgetMap.set(b.category_id, b.monthly_limit)
      }
      setBudgetByCatId(budgetMap)
      setAllLoading(false)
    }
    // fetchMepRates throws on a failed page rather than returning a short series;
    // stop the spinner so the page renders instead of hanging on a silent failure.
    loadAccumulated().catch((err) => {
      console.error('Dashboard load failed', err)
      setAllLoading(false)
    })
  }, [])

  // Shared balance can change from another tab/device (partner adds or deletes a
  // movement) without this component remounting — refetch it whenever the tab
  // regains focus, not just once at mount.
  useEffect(() => {
    function handleFocus() {
      loadBalance()
    }

    function handleVisibility() {
      if (document.visibilityState === 'visible') loadBalance()
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [loadBalance])

  useEffect(() => {
    async function load() {
      setLoading(true)

      const dateFrom = `${year}-${String(month).padStart(2, '0')}-01`
      const dateTo = lastDayOfMonth(year, month)

      // No fx query here: rates come from the series loaded once above, and each
      // movement converts with the rate of its own occurred_on.
      const movResult = await supabase
        .from('movements')
        .select('id, kind, scope, amount, currency, occurred_on, paid_by, category_id, categories(name)')
        .gte('occurred_on', dateFrom)
        .lte('occurred_on', dateTo)

      setMovements((movResult.data as unknown as Movement[]) ?? [])
      setLoading(false)
    }
    load()
  }, [year, month, refreshKey])

  // MEP rate for a given date, with carry-forward. Rebuilt only when the series
  // changes, so the per-movement lookups below stay cheap.
  const rateAt = useMemo(() => buildRateLookup(mepRates), [mepRates])

  // A budget is a monthly ceiling, not a dated movement, so there is no occurred_on
  // to look up: convert it with the rate at the end of the month being shown. For the
  // current month that date is in the future, and carry-forward returns today's rate.
  const monthEndRate = rateAt(lastDayOfMonth(year, month))

  function toDisplay(amount: number, currency: 'ARS' | 'USD', occurredOn: string): number {
    return convert(amount, currency, displayCurrency, rateAt(occurredOn)) ?? amount
  }

  // A movement with no rate for its date falls back to its raw amount, which silently
  // adds pesos to dollars. Count those so the total can say so instead of passing
  // itself off as correct — DATA_MODEL.md requires flagging it in the UI.
  function missingRate(m: { currency: 'ARS' | 'USD'; occurred_on: string }): boolean {
    return m.currency !== displayCurrency && rateAt(m.occurred_on) === null
  }

  const otherUser = profiles.find((p) => p.id !== currentUserId)

  // Finance summary — independent of selected month
  const activeDashInstallments = dashInstallments.filter((p) => {
    const today = new Date()
    const first = new Date(p.first_due_date + 'T12:00:00')
    const monthsElapsed = (today.getFullYear() - first.getFullYear()) * 12 + (today.getMonth() - first.getMonth())
    const paid = Math.max(0, Math.min(monthsElapsed + (today.getDate() >= first.getDate() ? 1 : 0), p.installment_count))
    return paid < p.installment_count
  })
  const dashMonthlyArs = activeDashInstallments.filter((p) => p.currency === 'ARS').reduce((s, p) => s + p.installment_amount, 0)
  const dashMonthlyUsd = activeDashInstallments.filter((p) => p.currency === 'USD').reduce((s, p) => s + p.installment_amount, 0)
  const dashInvArs = dashInvestments.filter((i) => i.currency === 'ARS').reduce((s, i) => s + i.current_value, 0)
  const dashInvUsd = dashInvestments.filter((i) => i.currency === 'USD').reduce((s, i) => s + i.current_value, 0)
  const hasFinanceData = activeDebtCount > 0 || dashMonthlyArs > 0 || dashMonthlyUsd > 0 || dashInvArs > 0 || dashInvUsd > 0

  // The debt is always handled in ARS (decision 2026-12-01); USD is only a reference
  // at today's MEP, answering "how much is this in dollars now".
  const totalBalance = sharedBalance?.summary.total ?? 0
  const todayRate = rateAt(localToday())

  function describeBalance(value: number): string {
    if (Math.abs(value) < 0.005) return formatAmount(0, 'ARS')
    return value > 0
      ? `${formatAmount(value, 'ARS')} a tu favor`
      : `${formatAmount(value, 'ARS')} a favor de ${otherUser?.display_name ?? 'la otra persona'}`
  }

  async function handleCloseMonth() {
    if (!sharedBalance || closingMonth) return
    setClosingMonth(true)
    setSettleError('')
    const { error } = await supabase.rpc('close_balance_month', {
      p_month: sharedBalance.summary.next_month_to_close,
    })
    if (error) setSettleError(error.message)
    setConfirmClose(false)
    await loadBalance()
    setClosingMonth(false)
  }

  async function handleSettle() {
    if (settling || Math.abs(totalBalance) < 1 || !householdId || !otherUser) return
    setSettling(true)
    setSettleError('')

    const isOwing = totalBalance < 0
    const absBalance = Math.abs(totalBalance)
    const settlePaidBy = isOwing ? currentUserId : otherUser.id
    const settleKind: 'expense' | 'income' = isOwing ? 'expense' : 'income'
    const settleCategoryId = isOwing ? liquidacionesIds.expense : liquidacionesIds.income

    const { error } = await supabase.from('movements').insert({
      household_id: householdId,
      created_by: currentUserId,
      owner_id: currentUserId,
      scope: 'loan',
      kind: settleKind,
      category_id: settleCategoryId,
      description: 'Saldo de deuda',
      amount: Math.round(absBalance * 100) / 100,
      currency: 'ARS',
      occurred_on: localToday(),
      paid_by: settlePaidBy,
    })

    if (error) {
      setSettleError(error.message)
      setSettling(false)
      return
    }

    await loadBalance()
    setRefreshKey((k) => k + 1)
    setSettling(false)
  }

  const filteredMovements = movements.filter((m) => {
    if (scopeFilter === 'mine') return m.scope === 'individual'
    if (scopeFilter === 'shared') return m.scope === 'shared' || m.scope === 'loan'
    return true
  })

  // Category breakdown (expenses only, all categories for bar chart)
  const catMap: Record<string, { value: number; id: string | null }> = {}
  filteredMovements
    .filter((m) => m.kind === 'expense')
    .forEach((m) => {
      const name = m.categories?.name ?? 'Sin categoría'
      if (!catMap[name]) catMap[name] = { value: 0, id: m.category_id }
      catMap[name].value += toDisplay(m.amount, m.currency, m.occurred_on)
    })

  const categoryData = Object.entries(catMap)
    .sort(([, a], [, b]) => b.value - a.value)
    .map(([name, { value, id }]) => ({ name, value, id }))

  // Monthly totals (excluded categories don't count)
  const totalExpenses = filteredMovements
    .filter((m) => m.kind === 'expense' && !excludedCategories.has(m.categories?.name ?? 'Sin categoría'))
    .reduce((sum, m) => sum + toDisplay(m.amount, m.currency, m.occurred_on), 0)

  const totalIncome = filteredMovements
    .filter((m) => m.kind === 'income')
    .reduce((sum, m) => sum + toDisplay(m.amount, m.currency, m.occurred_on), 0)

  const balance = totalIncome - totalExpenses

  const monthlyUnconverted = filteredMovements.filter(missingRate).length

  const maxCatValue = categoryData[0]?.value || 1

  return (
    <div className="min-h-screen bg-surface pb-16">
      <NavBar
        title="Dashboard"
        right={
          <button
            onClick={() => setDisplayCurrency((c) => (c === 'ARS' ? 'USD' : 'ARS'))}
            className="text-xs font-semibold bg-white/15 text-white px-2.5 py-1 rounded-lg"
          >
            {displayCurrency}
          </button>
        }
      />

      <div className="p-4 space-y-4 max-w-lg mx-auto">

        {/* Accumulated shared balance */}
        <div className="bg-card rounded-2xl p-4 shadow-sm">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
            Saldo compartido
          </p>
          {sharedBalance === null || allLoading ? (
            balanceError ? (
              <p className="text-xs text-negative">⚠ {balanceError}</p>
            ) : (
              <p className="text-sm text-gray-400">Cargando…</p>
            )
          ) : (
            <div className="space-y-3">
              {Math.abs(totalBalance) < 1 ? (
                <p className="text-sm text-gray-600 font-medium">Están al día ✓</p>
              ) : totalBalance > 0 ? (
                <p className="text-sm text-gray-900">
                  <span className="font-semibold">{otherUser?.display_name}</span>
                  {' te debe '}
                  <span className="font-bold text-green-600">{formatAmount(totalBalance, 'ARS')}</span>
                </p>
              ) : (
                <p className="text-sm text-gray-900">
                  {'Le debés '}
                  <span className="font-bold text-negative">{formatAmount(totalBalance, 'ARS')}</span>
                  {' a '}
                  <span className="font-semibold">{otherUser?.display_name}</span>
                </p>
              )}
              {displayCurrency === 'USD' && Math.abs(totalBalance) >= 1 && (
                <p className="text-xs text-gray-400">
                  {todayRate
                    ? `≈ ${formatAmount(totalBalance / todayRate, 'USD')} al MEP de hoy`
                    : 'Sin cotización MEP de hoy para mostrarlo en USD'}
                </p>
              )}

              <div className="border-t border-sand pt-2 space-y-1 text-xs text-gray-500">
                <div className="flex justify-between gap-2">
                  <span>Meses cerrados</span>
                  <span>{describeBalance(sharedBalance.summary.closed_total)}</span>
                </div>
                {Math.abs(sharedBalance.summary.adjustments) >= 0.005 && (
                  <div className="flex justify-between gap-2 text-amber-700">
                    <span>⚠ Cambios en meses cerrados</span>
                    <span>{describeBalance(sharedBalance.summary.adjustments)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span>Sin cerrar (desde {monthLabel(sharedBalance.summary.next_month_to_close)})</span>
                  <span>{describeBalance(sharedBalance.summary.open_total)}</span>
                </div>
                {Math.abs(sharedBalance.summary.adjustments) >= 0.005 && (
                  <p className="text-amber-700">
                    Se cargó, editó o borró algo con fecha de un mes ya cerrado. Entra en el próximo cierre.
                  </p>
                )}
              </div>

              {Math.abs(totalBalance) >= 1 && (
                <button
                  onClick={handleSettle}
                  disabled={settling}
                  className={`w-full ${totalBalance > 0 ? 'bg-green-600' : 'bg-negative'} text-white py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50 active:opacity-80 transition-opacity`}
                >
                  {settling ? 'Registrando…' : 'Saldar deuda'}
                </button>
              )}

              {sharedBalance.summary.can_close && (
                confirmClose ? (
                  <div className="space-y-2">
                    <p className="text-xs text-gray-600">
                      ¿Cerrar {monthLabel(sharedBalance.summary.next_month_to_close)}? Su saldo queda congelado y no se
                      puede reabrir. Lo que se cargue después con fecha de ese mes entra en el cierre siguiente.
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setConfirmClose(false)}
                        disabled={closingMonth}
                        className="flex-1 border border-sand text-gray-600 py-2 rounded-xl text-sm font-medium disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={handleCloseMonth}
                        disabled={closingMonth}
                        className="flex-1 bg-primary text-white py-2 rounded-xl text-sm font-semibold disabled:opacity-50"
                      >
                        {closingMonth ? 'Cerrando…' : 'Confirmar'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmClose(true)}
                    className="w-full border border-primary text-primary py-2 rounded-xl text-sm font-medium"
                  >
                    Cerrar {monthLabel(sharedBalance.summary.next_month_to_close)}
                  </button>
                )
              )}

              <details className="text-xs">
                <summary className="text-primary font-medium cursor-pointer">Historial de cierres</summary>
                <ul className="mt-2 space-y-1 text-gray-500">
                  {sharedBalance.closings.map((c) => (
                    <li key={c.id} className="flex justify-between gap-2">
                      <span>{c.is_opening ? `Saldo inicial (hasta ${monthLabel(c.month)})` : monthLabel(c.month)}</span>
                      <span>{describeBalance(c.debtor_id === currentUserId ? -c.amount_ars : c.amount_ars)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}
          {sharedBalance !== null && balanceError && (
            <p className="text-xs text-negative mt-2">⚠ No se pudo actualizar el saldo: {balanceError}</p>
          )}
          {settleError && <p className="text-xs text-negative mt-1">{settleError}</p>}
        </div>

        {/* Finance summary */}
        {(allLoading || hasFinanceData) && (
          <div className="bg-card rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Finanzas</p>
              <button onClick={() => navigate('/finances')} className="text-xs text-primary font-medium">
                Ver →
              </button>
            </div>
            {allLoading ? (
              <p className="text-sm text-gray-400">Cargando…</p>
            ) : (
              <div className="divide-y divide-sand">
                {activeDebtCount > 0 && (
                  <div className="flex justify-between items-center py-2">
                    <span className="text-sm text-gray-600">Deudas activas</span>
                    <span className="text-sm font-semibold text-gray-900">{activeDebtCount}</span>
                  </div>
                )}
                {(dashMonthlyArs > 0 || dashMonthlyUsd > 0) && (
                  <div className="flex justify-between items-center py-2">
                    <span className="text-sm text-gray-600">Cuotas / mes</span>
                    <div className="text-right">
                      {dashMonthlyArs > 0 && <p className="text-sm font-semibold text-gray-900">{formatAmount(dashMonthlyArs, 'ARS')}</p>}
                      {dashMonthlyUsd > 0 && <p className="text-sm font-semibold text-gray-900">{formatAmount(dashMonthlyUsd, 'USD')}</p>}
                    </div>
                  </div>
                )}
                {(dashInvArs > 0 || dashInvUsd > 0) && (
                  <div className="flex justify-between items-center py-2">
                    <span className="text-sm text-gray-600">Inversiones</span>
                    <div className="text-right">
                      {dashInvArs > 0 && <p className="text-sm font-semibold text-gray-900">{formatAmount(dashInvArs, 'ARS')}</p>}
                      {dashInvUsd > 0 && <p className="text-sm font-semibold text-gray-900">{formatAmount(dashInvUsd, 'USD')}</p>}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Scope filter */}
        <div className="flex justify-center">
          <div className="flex rounded-xl overflow-hidden border border-border bg-card shadow-sm">
            {([['mine', 'Mío'], ['shared', 'Nuestro'], ['all', 'Mío + Nuestro']] as const).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setScopeFilter(value)}
                className={`px-3 py-2 text-xs font-semibold transition-colors ${
                  scopeFilter === value
                    ? 'bg-gray-800 text-white'
                    : 'text-gray-400 hover:bg-gray-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Month selector */}
        <div className="flex justify-center">
          <select
            value={`${year}-${month}`}
            onChange={(e) => {
              const [y, m] = e.target.value.split('-').map(Number)
              setYear(y)
              setMonth(m)
            }}
            className="bg-card border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary shadow-sm"
          >
            {MONTH_OPTIONS.map(({ year: y, month: m, label }) => (
              <option key={`${y}-${m}`} value={`${y}-${m}`}>{label}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="flex justify-center pt-8 text-gray-400 text-sm">Cargando…</div>
        ) : (
          <>
            {/* Monthly summary */}
            <div className="bg-white rounded-2xl p-4 space-y-3 shadow-sm">
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-500">Gastos</span>
                <span className="text-sm font-semibold text-negative">
                  − {formatAmount(totalExpenses, displayCurrency)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-gray-500">Ingresos</span>
                <span className="text-sm font-semibold text-green-600">
                  + {formatAmount(totalIncome, displayCurrency)}
                </span>
              </div>
              <div className="border-t border-gray-100 pt-3 flex justify-between items-center">
                <span className="text-sm font-semibold text-gray-700">Balance</span>
                <span className={`text-sm font-bold ${balance >= 0 ? 'text-green-600' : 'text-negative'}`}>
                  {balance >= 0 ? '+' : '−'}{formatAmount(balance, displayCurrency)}
                </span>
              </div>
              {monthlyUnconverted > 0 && (
                <p className="border-t border-gray-100 pt-3 text-xs text-amber-700">
                  ⚠ {monthlyUnconverted === 1
                    ? 'Un movimiento no tiene cotización para su fecha'
                    : `${monthlyUnconverted} movimientos no tienen cotización para su fecha`}
                  {' '}y se sumaron sin convertir. Estos totales mezclan ARS y USD.
                </p>
              )}
            </div>

            {/* Category breakdown */}
            {categoryData.length > 0 ? (
              <div className="bg-card rounded-2xl p-4 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">
                    Gastos por categoría
                  </p>
                  <div className="flex rounded-lg overflow-hidden border border-border">
                    {(['bar', 'pie'] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => setChartType(t)}
                        className={`px-3 py-1 text-xs font-medium transition-colors ${
                          chartType === t
                            ? 'bg-gray-800 text-white'
                            : 'text-gray-400 hover:bg-gray-50'
                        }`}
                      >
                        {t === 'bar' ? 'Barras' : 'Torta'}
                      </button>
                    ))}
                  </div>
                </div>

                {chartType === 'bar' ? (
                  <div className="space-y-3">
                    {categoryData.map(({ name, value, id }) => {
                      const excluded = excludedCategories.has(name)
                      const color = getCategoryColor(name)
                      const budgetArs = id ? budgetByCatId.get(id) : undefined
                      const budgetInDisplay = budgetArs != null
                        ? (displayCurrency === 'ARS' ? budgetArs : (monthEndRate ? budgetArs / monthEndRate : null))
                        : null
                      const exceeded = budgetInDisplay != null && value > budgetInDisplay
                      return (
                        <div key={name} className="flex items-start gap-2">
                          <button
                            onClick={() => toggleCategory(name)}
                            className="mt-0.5 flex-shrink-0 w-4 h-4 rounded border flex items-center justify-center transition-colors"
                            style={excluded
                              ? { borderColor: '#D1D5DB', backgroundColor: 'white' }
                              : { borderColor: color, backgroundColor: color }
                            }
                            aria-label={excluded ? `Incluir ${name}` : `Excluir ${name}`}
                          >
                            {!excluded && (
                              <svg className="w-2.5 h-2.5 text-white" viewBox="0 0 10 10" fill="none">
                                <path d="M1.5 5l2.5 2.5 4.5-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            )}
                          </button>
                          <button
                            onClick={() => id && navigate(`/dashboard/categories/${id}?name=${encodeURIComponent(name)}`)}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="flex justify-between text-xs mb-1.5">
                              <span className={`font-medium truncate mr-2 transition-colors ${excluded ? 'text-gray-300' : 'text-gray-700'}`}>
                                {name}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {exceeded && !excluded && (
                                  <span className="text-red-500 font-bold leading-none">!</span>
                                )}
                                <span className={`whitespace-nowrap ${excluded ? 'text-gray-300' : exceeded && !excluded ? 'text-red-500 font-semibold' : 'text-gray-500'}`}>
                                  {formatAmount(value, displayCurrency)}
                                </span>
                              </div>
                            </div>
                            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{ width: `${(value / maxCatValue) * 100}%`, backgroundColor: excluded ? '#D1D5DB' : exceeded ? '#ef4444' : color }}
                              />
                            </div>
                          </button>
                        </div>
                      )
                    })}
                    <p className="text-xs text-gray-300 pt-1">Tocá una categoría para ver su evolución</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={categoryData.filter(({ name }) => !excludedCategories.has(name))}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={90}
                        label={({ percent }: { percent?: number }) =>
                          (percent ?? 0) >= 0.05 ? `${((percent ?? 0) * 100).toFixed(0)}%` : ''
                        }
                        labelLine={false}
                        onClick={(_, index) => {
                          const included = categoryData.filter(({ name }) => !excludedCategories.has(name))
                          const item = included[index]
                          if (item?.id) {
                            navigate(`/dashboard/categories/${item.id}?name=${encodeURIComponent(item.name)}`)
                          }
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        {categoryData.filter(({ name }) => !excludedCategories.has(name)).map((entry, i) => (
                          <Cell key={i} fill={getCategoryColor(entry.name)} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val) => formatAmount(val as number, displayCurrency)} />
                      <Legend
                        content={() => (
                          <div className="flex flex-wrap justify-center gap-2 mt-3">
                            {categoryData.map(({ name }) => {
                              const excluded = excludedCategories.has(name)
                              const color = getCategoryColor(name)
                              return (
                                <button
                                  key={name}
                                  onClick={() => toggleCategory(name)}
                                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors"
                                  style={{
                                    backgroundColor: excluded ? '#F3F4F6' : color + '26',
                                    color: excluded ? '#D1D5DB' : color,
                                  }}
                                >
                                  <span
                                    className="w-2 h-2 rounded-full flex-shrink-0"
                                    style={{ backgroundColor: excluded ? '#D1D5DB' : color }}
                                  />
                                  {name.length > 18 ? name.slice(0, 16) + '…' : name}
                                </button>
                              )
                            })}
                          </div>
                        )}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            ) : (
              <p className="text-center text-sm text-gray-400 pt-4">
                Sin gastos registrados este mes.
              </p>
            )}
          </>
        )}
      </div>

      <BottomNav />
    </div>
  )
}
