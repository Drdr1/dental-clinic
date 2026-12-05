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
import { History, Lock, Minus, PieChart, Plus, Printer, RotateCcw } from 'lucide-react'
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
  const [showHistory, setShowHistory] = useState(false)
  const [mFilter, setMFilter] = useState('all')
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
  const diffText = (d: number) => d === 0 ? t('cash.exactShort') : d > 0 ? t('cash.overShort', { amount: money(d) }) : t('cash.shortShort', { amount: money(-d) })
  const diffCls = (d: number | null) => d === null ? 'text-slate-400' : d === 0 ? 'text-emerald-700' : d < 0 ? 'text-red-600' : 'text-amber-700'

  type Move = { id: string; at: string | null; in: boolean; who: string; whoLink?: string; what: string; method: string; amount: number; faded: boolean }
  const moves: Move[] = s ? [
    ...s.payments.map((p) => ({
      id: p.id, at: p.at, in: !(p.amount < 0 || p.is_reversal), who: p.patient, whoLink: `/patients/${p.patient_id}`,
      what: [`#${p.receipt_no}`, p.note, p.taken_by].filter(Boolean).join(' · '), method: p.method, amount: p.amount, faded: p.is_reversal,
    })),
    ...s.cash_expenses.map((e) => ({
      id: e.id, at: null, in: false, who: [e.note, e.paid_to].filter(Boolean).join(' · ') || t(`fin.cat.${e.category}` as MessageKey),
      what: t(`fin.cat.${e.category}` as MessageKey), method: 'expense', amount: -e.amount, faded: false,
    })),
  ] : []
  const methods = [...new Set((s?.payments ?? []).map((p) => p.method))]
  const shownMoves = mFilter === 'all' ? moves : moves.filter((m) => m.method === mFilter)
  const METHOD_CHIP: Record<string, string> = {
    cash: 'bg-[#e6f6ee] text-[#13824b]', wallet: 'bg-[#fdeeee] text-[#c0392b]', instapay: 'bg-[#f2eefc] text-[#7c5cd6]',
    card: 'bg-[#e8f0fc] text-[#2463c9]', transfer: 'bg-[#e5f6f4] text-[#0f766e]', expense: 'bg-[#eef0f2] text-[#5f6b76]',
  }
  const nonCash = total - s_cashIn(s)
  function s_cashIn(x: typeof s) { return x ? (x.payments ?? []).filter((p) => !p.is_reversal && p.method === 'cash').reduce((a, p) => a + p.amount, 0) : 0 }
  const TH = 'px-4 py-3 text-start text-[11px] font-bold uppercase tracking-[.06em] text-slate-400'
  const btn2 = 'inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13.5px] font-bold text-slate-900 hover:bg-slate-50'

  return (
    <section className="page">
      <div className="tw space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-slate-900">{t('cash.title')}</h1>
            <p className="mt-0.5 text-[13px] font-semibold text-slate-500">
              {weekday(day)} · {s?.closing ? t('cash.dayClosed') : isToday ? t('cash.dayOpen') : t('cash.dayNotClosed')}
              {!isToday && <> · <button type="button" className="font-bold text-teal-700 hover:underline" onClick={() => setDay(todayLocal())}>{t('cash.backToToday')}</button></>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input type="date" value={day} max={todayLocal()} aria-label={t('cash.openDay')} title={t('cash.openDay')}
              onChange={(e) => e.target.value && setDay(e.target.value)}
              className="h-10 rounded-[10px] border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-700 focus:border-teal-600 focus:outline-none" />
            <button type="button" onClick={() => setShowHistory((v) => !v)} className={`${btn2} ${showHistory ? '!border-teal-200 !bg-teal-50 !text-teal-700' : ''}`}>
              <History className="h-4 w-4 text-slate-500" /><span>{t('cash.history')}</span>
            </button>
            {role === 'owner' && (
              <Link to="/finance" className={btn2}><PieChart className="h-4 w-4 text-slate-500" /><span>{t('cash.monthReport')}</span></Link>
            )}
            <button type="button" onClick={() => window.print()} className={btn2} aria-label={t('cash.print')} title={t('cash.print')}>
              <Printer className="h-4 w-4 text-slate-500" />
            </button>
            {role === 'owner' && s && !s.closing && (
              <button type="button" onClick={() => setPayingOut(true)}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
                <Minus className="h-4 w-4" strokeWidth={2.4} /><span>{t('cash.payOut')}</span>
              </button>
            )}
          </div>
        </div>

        {summary.isError && <ErrorNote error={summary.error} onRetry={() => summary.refetch()} />}
        {s && (
          <>
            <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
              {([
                [isToday ? t('cash.takenToday') : t('cash.takenDay'), money(total), 'text-slate-900'],
                [t('cash.in'), money(s.cash_in), 'text-[#13824b]'],
                [t('cash.out'), money(s.cash_out), 'text-[#c0392b]'],
                [t('cash.walletsCard'), money(nonCash), 'text-[#2463c9]'],
              ] as [string, string, string][]).map(([l, v, c]) => (
                <div key={l} className={`px-[18px] py-4 ${CARD}`}>
                  <p className="text-[13px] font-semibold text-slate-500">{l}</p>
                  <p className={`mt-1 text-[22px] font-extrabold leading-tight tracking-[-0.02em] tabular-nums ${c}`}>{v}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-12">
              <div className={`overflow-hidden lg:col-span-8 ${CARD}`}>
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3.5">
                  {[['all', t('lab.allLabs'), moves.length] as const,
                    ...methods.map((m) => [m, t(methodKey(m)), moves.filter((x) => x.method === m).length] as const),
                    ...(s.cash_expenses.length ? [['expense', t('cash.expensesChip'), s.cash_expenses.length] as const] : []),
                  ].map(([k, l, n]) => (
                    <button key={k} type="button" onClick={() => setMFilter(k)}
                      className={`h-[32px] whitespace-nowrap rounded-[9px] border px-3 text-[13px] font-bold ${mFilter === k ? 'border-[#17212b] bg-[#17212b] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                      {l} <span className={`ms-1 font-semibold ${mFilter === k ? 'text-white/60' : 'text-slate-400'}`}>{n}</span>
                    </button>
                  ))}
                </div>
                {shownMoves.length === 0 ? (
                  <div className="p-10 text-center text-[13px] font-semibold text-slate-500">{t('cash.noTakings')}</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] border-collapse">
                      <thead><tr className="border-b border-slate-200">
                        <th className={TH}>{t('cash.colTime')}</th><th className={TH} /><th className={TH}>{t('cash.colFrom')}</th>
                        <th className={TH}>{t('cash.colMethod')}</th><th className={`${TH} text-end`}>{t('common.egp')}</th>
                      </tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {shownMoves.map((m) => (
                          <tr key={m.id} className={`text-[13.5px] font-semibold ${m.faded ? 'opacity-55' : ''}`}>
                            <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-500">{m.at ? time(m.at) : '—'}</td>
                            <td className="w-10 py-3">
                              <span className={`grid h-7 w-7 place-items-center rounded-lg ${m.in ? 'bg-[#e6f6ee] text-[#13824b]' : 'bg-[#fdeeee] text-[#c0392b]'}`}>
                                {m.in ? <Plus className="h-3.5 w-3.5" strokeWidth={2.6} /> : <Minus className="h-3.5 w-3.5" strokeWidth={2.6} />}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              {m.whoLink ? <Link to={m.whoLink} className="font-bold text-slate-900 hover:text-teal-700">{m.who}</Link> : <span className="font-bold text-slate-900">{m.who}</span>}
                              <span className="block text-[12px] font-medium text-slate-500">{m.what}</span>
                            </td>
                            <td className="px-4 py-3"><span className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11.5px] font-bold ${METHOD_CHIP[m.method] ?? METHOD_CHIP.expense}`}>
                              {m.method === 'expense' ? t('cash.expenseChip') : t(methodKey(m.method))}</span></td>
                            <td className={`whitespace-nowrap px-4 py-3 text-end font-extrabold tabular-nums ${m.in ? 'text-slate-900' : 'text-[#c0392b]'}`}>
                              {m.amount > 0 ? '+' : '−'}{Math.abs(m.amount).toLocaleString('en-US')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-[12.5px] font-semibold text-slate-500">
                  <span>{t('cash.movesN', { n: shownMoves.length })}</span>
                  <span>{t('cash.labInExpenses')}</span>
                </div>
              </div>

              <div className={`p-5 lg:col-span-4 ${CARD}`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-[15px] font-extrabold text-slate-900">{t('cash.closeTitle')}</h3>
                  <span className={`rounded-md px-2 py-0.5 text-[11.5px] font-bold ${s.closing ? 'bg-[#eef0f2] text-[#5f6b76]' : 'bg-[#e6f6ee] text-[#13824b]'}`}>
                    {s.closing ? t('cash.closedChip') : t('cash.openChip')}
                  </span>
                </div>
                <dl className="mt-3.5 space-y-2 text-[13px] font-semibold">
                  {([
                    [t('cash.float'), money(s.opening_float), 'text-slate-900'],
                    [t('cash.cashPaymentsIn'), `+${money(s.cash_in)}`, 'text-[#13824b]'],
                    [t('cash.cashExpensesOut'), `−${money(s.cash_out)}`, 'text-[#c0392b]'],
                    [t('cash.walletsNotInDrawer'), money(nonCash), 'text-slate-400'],
                  ] as [string, string, string][]).map(([l, v, c]) => (
                    <div key={l} className="flex items-center justify-between gap-3"><dt className="text-slate-500">{l}</dt><dd className={`font-extrabold tabular-nums ${c}`}>{v}</dd></div>
                  ))}
                </dl>
                <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-3.5">
                  <span className="text-[15px] font-extrabold text-slate-900">{t('cash.expected')}</span>
                  <span className="text-[17px] font-extrabold tabular-nums text-slate-900">{money(s.expected_cash)}</span>
                </div>

                {s.closing ? (
                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[13px] font-semibold text-slate-700">
                      <div className="flex items-center gap-2 font-extrabold text-slate-900"><Lock className="h-4 w-4 text-slate-500" />{t('cash.closedLocked')}</div>
                      <div className="mt-1.5 flex justify-between"><span>{t('cash.counted')}</span><span className="font-extrabold tabular-nums">{money(s.closing.counted_cash)}</span></div>
                      <div className="flex justify-between"><span>{t('cash.difference')}</span><span className={`font-extrabold ${diffCls(s.closing.difference)}`}>{diffText(s.closing.difference)}</span></div>
                      {s.closing.reason && <div className="mt-1 text-[12px] text-slate-500">{t('cash.reason')}: {s.closing.reason}</div>}
                      <div className="mt-1 text-[12px] text-slate-500">{t('cash.closedBy', { name: closers.data?.get(s.closing.closed_by) ?? '', date: fmtDate(s.closing.closed_at) })}</div>
                    </div>
                    {role === 'owner' && (
                      <button type="button" onClick={() => { setReopenWhy(''); setReopening(true) }}
                        className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[10px] border border-slate-200 bg-white text-[13.5px] font-bold text-slate-900 hover:bg-slate-50">
                        <RotateCcw className="h-4 w-4" />{t('cash.reopen')}
                      </button>
                    )}
                  </div>
                ) : (
                  <form onSubmit={onSubmit} className="mt-4 space-y-3">
                    <label className="block text-[13px] font-bold text-slate-900">{t('cash.counted')}</label>
                    <div className="relative">
                      <input type="number" min="0" step="any" dir="ltr" required value={counted} placeholder={String(s.expected_cash)}
                        onChange={(e) => setCounted(e.target.value)}
                        className="h-12 w-full rounded-[10px] border border-teal-200 bg-teal-50 pl-4 pr-14 text-[16px] font-extrabold tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none" />
                      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[12px] font-bold text-slate-400">{t('common.egp')}</span>
                    </div>
                    <button type="button" onClick={() => setCounted(String(s.expected_cash))} className="text-[12px] font-bold text-teal-700 hover:underline">
                      {t('cash.fillExact', { amount: money(s.expected_cash) })}
                    </button>
                    {diff !== null && (
                      <div className={`flex items-center justify-between rounded-[10px] px-3.5 py-2.5 text-[13px] font-bold ${diff === 0 ? 'bg-[#e6f6ee] text-[#13824b]' : diff < 0 ? 'bg-[#fdeeee] text-[#c0392b]' : 'bg-[#fdf3e3] text-[#a4620a]'}`}>
                        <span>{t('cash.difference')}</span><span className="tabular-nums">{diffText(diff)}</span>
                      </div>
                    )}
                    {needsReason && (
                      <input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder={t('cash.reasonHintShort')}
                        aria-label={t('cash.reason')}
                        className="h-10 w-full rounded-[10px] border border-red-200 px-3.5 text-[13px] font-semibold text-slate-900 focus:border-red-500 focus:outline-none" />
                    )}
                    {save.isError && <ErrorNote error={save.error} />}
                    <button type="submit" disabled={!canSave || save.isPending}
                      className={`inline-flex h-12 w-full items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-bold text-white transition-colors ${canSave ? 'bg-teal-700 hover:bg-teal-800' : 'bg-slate-300'}`}>
                      <Lock className="h-4 w-4" />{save.isPending ? t('common.saving') : counted === '' ? t('cash.countToClose') : t('cash.close')}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {showHistory && (
              <div className={CARD}>
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
                  <h3 className="text-[15px] font-extrabold text-slate-900">{t('cash.history')}</h3>
                  {(history.data?.length ?? 0) > 5 && (
                    <button type="button" className="text-[13px] font-bold text-teal-700 hover:underline" onClick={() => setShowAll((v) => !v)}>{showAll ? t('plan.showLess') : t('cash.all')}</button>
                  )}
                </div>
                {history.data?.length === 0 && <div className="p-8 text-center text-[13px] text-slate-500">{t('cash.noHistory')}</div>}
                <div className="divide-y divide-slate-100">
                  {recent.map((c) => (
                    <button key={c.id} type="button" onClick={() => setDay(c.business_date)}
                      className="flex w-full items-center justify-between px-5 py-3 text-start text-[13.5px] font-semibold hover:bg-slate-50">
                      <span><span className="block font-bold text-slate-900">{weekday(c.business_date)}</span>
                        <span className="block text-[12px] text-slate-500">{closers.data?.get(c.closed_by) ?? ''}</span></span>
                      <span className="text-end tabular-nums"><span className="block font-extrabold text-slate-900">{money(c.counted_cash)}</span>
                        <span className={`block text-[12px] font-bold ${diffCls(c.difference)}`}>{c.difference === 0 ? t('cash.exactShort') : `${c.difference > 0 ? '+' : ''}${c.difference}`}</span></span>
                    </button>
                  ))}
                </div>
              </div>
            )}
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
