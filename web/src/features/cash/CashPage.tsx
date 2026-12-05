import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { Link } from 'react-router'
import { useI18n } from '../../i18n'
import type { MessageKey } from '../../i18n/en'
import { methodKey } from '../payments/labels'
import { ErrorNote } from '../../components/ErrorNote'
import { todayLocal } from '../../lib/dates'
import { closeDay, getClosers, getClosings, getDay, reopenDay } from './api'
import { Modal } from '../../components/Modal'
import { CheckCircle2, History, Lock, PieChart, Plus, Printer, RotateCcw } from 'lucide-react'
import { AUTO_CATEGORIES, CATEGORIES, addExpense, type ExpenseCategory } from '../finance/api'

export function CashPage() {
  const { clinicId, role } = useMember()
  const { t, money, date: fmtDate, time, lang } = useI18n()
  const qc = useQueryClient()
  const [day, setDay] = useState(todayLocal())
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [payingOut, setPayingOut] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [reopenWhy, setReopenWhy] = useState('')
  const [out, setOut] = useState<{ note: string; amount: string; category: ExpenseCategory }>({ note: '', amount: '', category: 'other' })
  // Reception holds the drawer and counts it at night, so she gets this
  // screen. The money reports stay owner-only.
  const canCash = role === 'owner' || role === 'receptionist'

  const summary = useQuery({ queryKey: ['cash', clinicId, day], queryFn: () => getDay(clinicId, day), enabled: canCash })
  const history = useQuery({ queryKey: ['cash-history', clinicId], queryFn: () => getClosings(clinicId), enabled: canCash })
  const closers = useQuery({ queryKey: ['closers', clinicId], queryFn: () => getClosers(clinicId), enabled: canCash })

  const save = useMutation({
    mutationFn: () => closeDay(clinicId, day, Number(counted), reason, note),
    onSuccess: () => {
      setCounted(''); setReason(''); setNote('')
      qc.invalidateQueries({ queryKey: ['cash'] })
      qc.invalidateQueries({ queryKey: ['cash-history'] })
    },
  })

  const reopen = useMutation({
    mutationFn: () => reopenDay(clinicId, day, reopenWhy),
    onSuccess: () => {
      setReopening(false); setReopenWhy('')
      qc.invalidateQueries({ queryKey: ['cash'] })
      qc.invalidateQueries({ queryKey: ['cash-history'] })
    },
  })

  // Petty cash out of the drawer is an expense paid in cash on that day (owner only, as expenses are).
  const payOut = useMutation({
    mutationFn: () => addExpense(clinicId, { spent_on: day, category: out.category, amount: Number(out.amount), method: 'cash', paid_to: '', note: out.note }),
    onSuccess: () => {
      setPayingOut(false); setOut({ note: '', amount: '', category: 'other' })
      qc.invalidateQueries({ queryKey: ['cash'] }); qc.invalidateQueries({ queryKey: ['finance'] })
    },
  })

  if (!canCash) return <section className="page"><p className="empty">{t('cash.ownerOnly')}</p></section>

  const s = summary.data
  const diff = s && counted !== '' ? Math.round((Number(counted) - s.expected_cash) * 100) / 100 : null
  const needsReason = diff !== null && diff !== 0
  const canSave = counted !== '' && Number(counted) >= 0 && (!needsReason || reason.trim().length > 0)

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (canSave && !save.isPending) save.mutate()
  }

  const isToday = day === todayLocal()
  const total = (s?.payments ?? []).filter((p) => !p.is_reversal).reduce((sum, p) => sum + p.amount, 0)
  const recent = showAll ? history.data ?? [] : (history.data ?? []).slice(0, 5)
  const weekday = (d: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${d}T12:00:00`))

  const CARD = 'rounded-[14px] border border-slate-200 bg-white'
  const byMethod = (m: string[]) => (s?.payments ?? []).filter((p) => !p.is_reversal && m.includes(p.method))
  const sumOf = (m: string[]) => byMethod(m).reduce((x, p) => x + p.amount, 0)
  const diffText = (d: number) => d === 0 ? t('cash.exactShort') : d > 0 ? t('cash.overShort', { amount: money(d) }) : t('cash.shortShort', { amount: money(-d) })
  const diffCls = (d: number | null) => d === null ? 'text-slate-400' : d === 0 ? 'text-emerald-700' : d < 0 ? 'text-red-600' : 'text-amber-700'

  return (
    <section className="page">
      <div className="tw space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {weekday(day)} · {s?.closing ? t('cash.dayClosed') : isToday ? t('cash.dayOpen') : t('cash.dayNotClosed')}
              {!isToday && <> · <button type="button" className="font-semibold text-teal-700 hover:underline" onClick={() => setDay(todayLocal())}>{t('cash.backToToday')}</button></>}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{t('cash.title')}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={day} max={todayLocal()} aria-label={t('cash.openDay')} title={t('cash.openDay')}
              onChange={(e) => e.target.value && setDay(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none" />
            {role === 'owner' && (
              <Link to="/finance" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50">
                <PieChart className="h-3.5 w-3.5" /><span>{t('cash.monthReport')}</span>
              </Link>
            )}
            <button type="button" onClick={() => window.print()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50">
              <Printer className="h-3.5 w-3.5" /><span>{t('cash.print')}</span>
            </button>
          </div>
        </div>

        {summary.isError && <ErrorNote error={summary.error} onRetry={() => summary.refetch()} />}
        {s && (
          <>
            <div className={`grid grid-cols-1 divide-y divide-slate-200/80 sm:grid-cols-2 lg:grid-cols-5 lg:divide-x lg:divide-y-0 rtl:lg:divide-x-reverse ${CARD}`}>
              <div className="p-5">
                <span className="text-xs font-medium text-slate-500">{t('cash.in')}</span>
                <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{money(s.cash_in)}</div>
                <span className="mt-1 block text-[11px] tabular-nums text-slate-400">{t('cash.receiptsN', { n: byMethod(['cash']).length })}</span>
              </div>
              <div className="p-5">
                <span className="text-xs font-medium text-slate-500">{t('cash.transfersIn')}</span>
                <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{money(sumOf(['instapay', 'wallet', 'transfer']))}</div>
                <span className="mt-1 block text-[11px] tabular-nums text-slate-400">{t('cash.transfersN', { n: byMethod(['instapay', 'wallet', 'transfer']).length })}</span>
              </div>
              <div className="p-5">
                <span className="text-xs font-medium text-slate-500">{t('cash.cardIn')}</span>
                <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{money(sumOf(['card']))}</div>
                <span className="mt-1 block text-[11px] tabular-nums text-slate-400">{byMethod(['card']).length} POS</span>
              </div>
              <div className="p-5">
                <span className="text-xs font-medium text-red-700">{t('cash.out')}</span>
                <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-red-600">-{money(s.cash_out)}</div>
                <span className="mt-1 block text-[11px] tabular-nums text-slate-400">{t('cash.vouchersN', { n: s.cash_expenses.length })}</span>
              </div>
              <div className="bg-teal-50/70 p-5">
                <span className="text-xs font-semibold text-teal-900">{t('cash.expected')}</span>
                <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-teal-900">{money(s.expected_cash)}</div>
                <span className="mt-1 block text-[11px] text-teal-700">{t('cash.expectedFormula', { float: money(s.opening_float) })}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className={`lg:col-span-8 ${CARD}`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-[15px] font-extrabold text-slate-900">{t('cash.closeTitle')}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {s.closing
                        ? t('cash.closedBy', { name: closers.data?.get(s.closing.closed_by) ?? '', date: fmtDate(s.closing.closed_at) })
                        : t('cash.countedHint')}
                    </p>
                  </div>
                  {s.closing && role === 'owner' && (
                    <button type="button" onClick={() => { setReopenWhy(''); setReopening(true) }}
                      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100">
                      <RotateCcw className="h-3.5 w-3.5" /><span>{t('cash.reopen')}</span>
                    </button>
                  )}
                </div>

                {s.closing ? (
                  <div className="p-5">
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs">
                      <div className="flex items-center gap-3">
                        <Lock className="h-5 w-5 text-emerald-700" />
                        <div>
                          <div className="font-semibold text-emerald-950">{t('cash.closedLocked')}</div>
                          <div className="mt-0.5 text-emerald-800">
                            {t('cash.expected')}: <strong className="tabular-nums">{money(s.closing.expected_cash)}</strong>
                            <span className="mx-2">·</span>
                            {t('cash.counted')}: <strong className="tabular-nums">{money(s.closing.counted_cash)}</strong>
                            <span className="mx-2">·</span>
                            <strong className={diffCls(s.closing.difference)}>{diffText(s.closing.difference)}</strong>
                          </div>
                          {s.closing.reason && <div className="mt-1 text-[11px] text-slate-600">{t('cash.reason')}: {s.closing.reason}</div>}
                        </div>
                      </div>
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    </div>
                  </div>
                ) : (
                  <form onSubmit={onSubmit} className="space-y-4 p-5 text-xs">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block font-medium text-slate-700">{t('cash.counted')}</label>
                        <input type="number" min="0" step="any" dir="ltr" required value={counted} placeholder={String(s.expected_cash)}
                          onChange={(e) => setCounted(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-semibold tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none" />
                        <button type="button" onClick={() => setCounted(String(s.expected_cash))} className="mt-1.5 text-[11px] font-medium text-teal-700 hover:underline">
                          {t('cash.fillExact', { amount: money(s.expected_cash) })}
                        </button>
                      </div>
                      <div className={`flex flex-col justify-center rounded-xl border p-4 ${
                        diff === null ? 'border-slate-200 bg-slate-50/70' : diff === 0 ? 'border-emerald-200 bg-emerald-50/60' : diff < 0 ? 'border-red-200 bg-red-50/60' : 'border-amber-200 bg-amber-50/60'}`}>
                        <span className="text-[11px] font-medium text-slate-500">{t('cash.difference')}</span>
                        <div className={`mt-1 text-[20px] font-extrabold tabular-nums ${diffCls(diff)}`}>{diff === null ? '—' : diffText(diff)}</div>
                      </div>
                    </div>
                    {needsReason && (
                      <div>
                        <label className="mb-1.5 block font-medium text-red-700">{t('cash.reason')}</label>
                        <input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder={t('cash.reasonHintShort')}
                          className="w-full rounded-lg border border-red-200 bg-red-50/30 px-3.5 py-2 text-xs text-slate-900 focus:border-red-500 focus:outline-none" />
                      </div>
                    )}
                    {save.isError && <ErrorNote error={save.error} />}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[11px] text-slate-500">{t('cash.finalHint')}</p>
                      <button type="submit" disabled={!canSave || save.isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-teal-800 disabled:opacity-50">
                        <Lock className="h-3.5 w-3.5" /><span>{save.isPending ? t('common.saving') : t('cash.close')}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <div className={`lg:col-span-4 ${CARD}`}>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-teal-700" />
                    <h3 className="text-[15px] font-extrabold text-slate-900">{t('cash.history')}</h3>
                  </div>
                  {(history.data?.length ?? 0) > 5 && (
                    <button type="button" className="text-xs font-medium text-teal-700 hover:underline" onClick={() => setShowAll((v) => !v)}>{showAll ? t('plan.showLess') : t('cash.all')}</button>
                  )}
                </div>
                {history.data?.length === 0 && <div className="p-8 text-center text-xs text-slate-500">{t('cash.noHistory')}</div>}
                <div className="divide-y divide-slate-100">
                  {recent.map((c) => (
                    <button key={c.id} type="button" onClick={() => setDay(c.business_date)}
                      className="flex w-full items-center justify-between px-5 py-3.5 text-start text-xs transition-colors hover:bg-slate-50/80">
                      <div>
                        <div className="font-semibold tabular-nums text-slate-900">{weekday(c.business_date)}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{closers.data?.get(c.closed_by) ?? ''}</div>
                      </div>
                      <div className="text-end tabular-nums">
                        <div className="font-semibold text-slate-900">{money(c.counted_cash)}</div>
                        <div className={`text-[11px] font-medium ${diffCls(c.difference)}`}>{c.difference === 0 ? t('cash.exactShort') : `${c.difference > 0 ? '+' : ''}${c.difference}`}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className={CARD}>
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                  <h3 className="text-[15px] font-extrabold text-slate-900">{t('cash.paidOut')}</h3>
                  {role === 'owner' && !s.closing && (
                    <button type="button" onClick={() => setPayingOut(true)}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800">
                      <Plus className="h-3.5 w-3.5" /><span>{t('cash.payOut')}</span>
                    </button>
                  )}
                </div>
                {s.cash_expenses.length === 0 && <div className="p-8 text-center text-xs text-slate-500">{t('cash.nothingOut')}</div>}
                <div className="divide-y divide-slate-100">
                  {s.cash_expenses.map((e) => (
                    <div key={e.id} className="flex items-center justify-between px-5 py-3.5 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900">{[e.note, e.paid_to].filter(Boolean).join(' · ') || t(`fin.cat.${e.category}` as MessageKey)}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">{t(`fin.cat.${e.category}` as MessageKey)}</div>
                      </div>
                      <span className="font-semibold tabular-nums text-red-600">-{money(e.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className={CARD}>
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                  <h3 className="text-[15px] font-extrabold text-slate-900">{isToday ? t('cash.todayTakings') : t('cash.dayTakings')}</h3>
                  {s.payments.length > 0 && <span className="text-[11px] text-slate-500">{t('cash.takingsSub', { n: s.payments.length, total: money(total), cash: money(s.cash_in) })}</span>}
                </div>
                {s.payments.length === 0 && <div className="p-8 text-center text-xs text-slate-500">{t('cash.noTakings')}</div>}
                <div className="divide-y divide-slate-100">
                  {s.payments.map((p) => (
                    <div key={p.id} className={`flex items-center justify-between px-5 py-3.5 text-xs ${p.is_reversal ? 'bg-slate-50/70 opacity-60' : ''}`}>
                      <div>
                        <div className="font-semibold text-slate-900">
                          <span className="font-medium tabular-nums text-slate-500">#{p.receipt_no}</span> ·{' '}
                          <Link to={`/patients/${p.patient_id}`} className="hover:text-teal-700">{p.patient}</Link>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {[time(p.at), t(methodKey(p.method)), p.method !== 'cash' ? t('cash.notInDrawer') : null, p.taken_by, p.note].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <span className={`whitespace-nowrap font-semibold tabular-nums ${p.amount < 0 || p.is_reversal ? 'text-red-600' : 'text-emerald-700'}`}>
                        {p.amount > 0 ? '+' : ''}{money(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {reopening && (
        <Modal title={t('cash.reopen')} onClose={() => setReopening(false)}>
          <form className="dialog-form" onSubmit={(e) => { e.preventDefault(); if (reopenWhy.trim()) reopen.mutate() }}>
            <p className="muted">{t('cash.reopenHint')}</p>
            <label className="field"><span>{t('cash.reopenReason')}</span>
              <input required autoFocus value={reopenWhy} onChange={(e) => setReopenWhy(e.target.value)} maxLength={200}
                placeholder={t('cash.reopenPlaceholder')} /></label>
            {reopen.isError && <ErrorNote error={reopen.error} />}
            <div className="dialog-actions">
              <button type="submit" className="btn btn-primary" disabled={reopen.isPending || !reopenWhy.trim()}>{t('cash.reopen')}</button>
              <button type="button" className="btn" onClick={() => setReopening(false)}>{t('common.cancel')}</button>
            </div>
          </form>
        </Modal>
      )}

      {payingOut && (
        <Modal title={t('cash.payOut')} onClose={() => setPayingOut(false)}>
          <form className="dialog-form" onSubmit={(e) => { e.preventDefault(); if (Number(out.amount) > 0) payOut.mutate() }}>
            <label className="field"><span>{t('cash.outWhat')}</span>
              <input required autoFocus value={out.note} onChange={(e) => setOut({ ...out, note: e.target.value })} placeholder={t('cash.outWhatHint')} maxLength={200} /></label>
            <label className="field"><span>{t('pay.amount')}</span>
              <input type="number" min="1" step="any" dir="ltr" required value={out.amount} onChange={(e) => setOut({ ...out, amount: e.target.value })} /></label>
            <label className="field"><span>{t('fin.category')}</span>
              <select value={out.category} onChange={(e) => setOut({ ...out, category: e.target.value as ExpenseCategory })}>
                {CATEGORIES.filter((c) => !AUTO_CATEGORIES.includes(c)).map((c) => <option key={c} value={c}>{t(`fin.cat.${c}` as MessageKey)}</option>)}
              </select></label>
            {payOut.isError && <ErrorNote error={payOut.error} />}
            <div className="dialog-actions">
              <button type="submit" className="btn btn-primary" disabled={payOut.isPending}>{t('common.save')}</button>
              <button type="button" className="btn" onClick={() => setPayingOut(false)}>{t('common.cancel')}</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}
