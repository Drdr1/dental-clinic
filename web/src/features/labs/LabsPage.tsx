import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { toIsoDate } from '../../lib/dates'
import { Modal } from '../../components/Modal'
import { addLab, getCases, getInvoiceCheck, getLabs, updateCase, type LabCase, type LabFilter } from './api'
import { todayLocal } from '../../lib/dates'
import { templates, waMessage } from '../../lib/whatsapp'
import { ArrowRight, CheckCircle2, MessageSquare, Pencil, Plus } from 'lucide-react'
import { LabCaseDialog } from './LabCaseDialog'
import { LabCaseList } from './LabCaseList'


function monthRange(offset: number) {
  const d = new Date()
  const from = new Date(d.getFullYear(), d.getMonth() + offset, 1)
  const to = offset === 0 ? new Date() : new Date(d.getFullYear(), d.getMonth() + offset + 1, 0)
  return { from: toIsoDate(from), to: toIsoDate(to) }
}

export function LabsPage() {
  const { clinicId, clinicName, role } = useMember()
  const { t, money, lang, day } = useI18n()
  const [editing, setEditing] = useState<LabCase | null>(null)
  const qc = useQueryClient()
  const [filter, setFilter] = useState<LabFilter>('open')
  const [adding, setAdding] = useState(false)
  const [newLab, setNewLab] = useState<null | { name: string; phone: string }>(null)
  const q = useQuery({ queryKey: ['lab-cases', clinicId, filter], queryFn: () => getCases(clinicId, filter), enabled: filter === 'done' })
  // The board: everything still open or back at the clinic and not fitted yet.
  const board = useQuery({
    queryKey: ['lab-cases', clinicId, 'board'],
    queryFn: async () => {
      const rows = [...await getCases(clinicId, 'open'), ...await getCases(clinicId, 'received')]
      return [...new Map(rows.map((c) => [c.id, c])).values()]
    },
  })
  const [showBalances, setShowBalances] = useState(false)
  const [labFilter, setLabFilter] = useState('')
  const update = useMutation({
    mutationFn: (a: { id: string; patch: Parameters<typeof updateCase>[1] }) => updateCase(a.id, a.patch),
    onSuccess: () => { for (const k of ['lab-cases', 'lab-counts', 'today', 'finance', 'lab-invoice', 'nav-counts']) qc.invalidateQueries({ queryKey: [k] }) },
  })
  // The three counts on the chips, whichever list is showing.
  const counts = useQuery({
    queryKey: ['lab-counts', clinicId],
    queryFn: async () => {
      const [open, received, done] = await Promise.all([
        getCases(clinicId, 'open'), getCases(clinicId, 'received'), getCases(clinicId, 'done'),
      ])
      const monthStart = monthRange(0).from
      return {
        open: open.length, late: open.filter((c) => c.stage_late).length, received: received.length,
        done: done.filter((c) => (c.fitted_on ?? '') >= monthStart).length,
        fitted: done.filter((c) => (c.fitted_on ?? '') >= monthStart),
        // How long each lab takes, from the cases that came back (recent ones first).
        turnaround: [...received, ...done].filter((c) => c.turnaround_days != null),
      }
    },
  })
  // What the clinic expects to be billed for work that came back: this month or last.
  const [monthOffset, setMonthOffset] = useState(0)
  const month = monthRange(-monthOffset)
  const labs = useQuery({ queryKey: ['labs', clinicId], queryFn: () => getLabs(clinicId) })
  const invoice = useQuery({
    queryKey: ['lab-invoice', clinicId, month.from, month.to],
    queryFn: () => getInvoiceCheck(clinicId, month.from, month.to),
  })
  const saveLab = useMutation({
    mutationFn: (l: { name: string; phone: string }) => addLab(clinicId, l.name, l.phone),
    onSuccess: () => { setNewLab(null); qc.invalidateQueries({ queryKey: ['labs'] }) },
  })

  // Nearest patient appointment first: that is the work to chase.
  const cases = [...(q.data ?? [])].sort((a, b) =>
    (a.next_appointment_at ?? '9999').localeCompare(b.next_appointment_at ?? '9999') ||
    (a.next_due ?? '9999').localeCompare(b.next_due ?? '9999'))
  const monthName = (offset: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'long' })
    .format(new Date(new Date().getFullYear(), new Date().getMonth() - offset, 1))
  const expectedTotal = (invoice.data ?? []).reduce((s, r) => s + r.expected, 0)

  const byLab = new Map<string, { name: string; days: number[] }>()
  for (const c of counts.data?.turnaround ?? []) {
    if (!c.lab_id) continue
    const e = byLab.get(c.lab_id) ?? { name: c.lab_name ?? '', days: [] }
    e.days.push(c.turnaround_days as number)
    byLab.set(c.lab_id, e)
  }
  const speed = [...byLab].map(([id, e]) => ({ id, name: e.name, avg: Math.round(e.days.reduce((a, b) => a + b, 0) / e.days.length) }))
    .sort((a, b) => a.avg - b.avg)
  const slowest = Math.max(1, ...speed.map((x) => x.avg))

  const CARD = 'rounded-[14px] border border-slate-200 bg-white'
  const labPhone = new Map((labs.data ?? []).map((l) => [l.id, l.phone]))
  const everything = board.data ?? []
  const all = labFilter ? everything.filter((c) => c.lab_id === labFilter) : everything
  const fittedAll = counts.data?.fitted ?? []
  const fitted = labFilter ? fittedAll.filter((c) => c.lab_id === labFilter) : fittedAll
  const stageOf = (c: LabCase) => (c.stage ?? 'at_lab') as string
  const lateFirst = (xs: LabCase[]) => [...xs].sort((x, y) => Number(!!y.stage_late) - Number(!!x.stage_late) || (y.days_late ?? 0) - (x.days_late ?? 0))
  const columns = [
    { id: 'lab', title: t('lab.col.atLab'), dot: '#7c3aed', items: lateFirst(all.filter((c) => ['at_lab', 'awaiting_tryin', 'awaiting_delivery'].includes(stageOf(c)))) },
    { id: 'tryin', title: t('lab.col.tryin'), dot: '#d48806', items: lateFirst(all.filter((c) => stageOf(c) === 'tryin_ready')) },
    { id: 'back', title: t('lab.col.back'), dot: '#2463c9', items: all.filter((c) => ['received', 'delivered'].includes(stageOf(c))) },
    { id: 'fitted', title: t('lab.col.fitted'), dot: '#13824b', items: fitted },
  ]
  const labCounts = new Map<string, { name: string; n: number }>()
  for (const c of everything) {
    if (!c.lab_id) continue
    const e = labCounts.get(c.lab_id) ?? { name: c.lab_name ?? '', n: 0 }
    e.n++
    labCounts.set(c.lab_id, e)
  }
  const lateCount = everything.filter((c) => c.stage_late && !['received', 'delivered'].includes(stageOf(c))).length
  const act = (c: LabCase, patch: Parameters<typeof updateCase>[1]) => update.mutate({ id: c.id!, patch })
  const today = todayLocal()

  return (
    <section className="page">
      <div className="tw space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-slate-900">{t('lab.title')}</h1>
            <p className="mt-0.5 text-[13px] font-semibold text-slate-500">{counts.data ? t('lab.subtitle', { n: counts.data.open, late: counts.data.late }) : ' '}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-0.5 rounded-[10px] border border-slate-200 bg-white p-0.5">
              {(['open', 'done'] as const).map((f) => (
                <button key={f} type="button" onClick={() => setFilter(f)}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] font-bold transition-colors ${(filter === 'done') === (f === 'done') ? 'bg-teal-100 text-teal-700' : 'text-slate-500 hover:text-slate-900'}`}>
                  {f === 'open' ? t('lab.viewBoard') : t('lab.chip.done', { n: counts.data?.done ?? '' })}
                </button>
              ))}
            </div>
            {role !== 'receptionist' && (
              <button type="button" onClick={() => setShowBalances((v) => !v)}
                className={`h-10 shrink-0 whitespace-nowrap rounded-[10px] border px-3.5 text-[13.5px] font-bold transition-colors ${showBalances ? 'border-teal-200 bg-teal-50 text-teal-700' : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'}`}>
                {t('lab.invoiceTitle')}
              </button>
            )}
            <button type="button" onClick={() => setNewLab({ name: '', phone: '' })}
              className="h-10 shrink-0 whitespace-nowrap rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13.5px] font-bold text-slate-900 hover:bg-slate-50">
              {t('lab.addLab')}
            </button>
            <button type="button" onClick={() => setAdding(true)}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
              <Plus className="h-4 w-4" strokeWidth={2.4} /><span>{t('lab.new')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {([
            [t('lab.col.atLab'), String(columns[0].items.length), 'text-[#7c3aed]'],
            [t('lab.col.tryin'), String(columns[1].items.length), 'text-slate-900'],
            [t('lab.col.late'), String(lateCount), lateCount ? 'text-[#c0392b]' : 'text-slate-900'],
            role !== 'receptionist'
              ? [t('lab.feesMonth', { month: monthName(0) }), money(expectedTotal), 'text-slate-900']
              : [t('lab.col.back'), String(columns[2].items.length), 'text-slate-900'],
          ] as [string, string, string][]).map(([l, v, c]) => (
            <div key={l} className={`px-[18px] py-4 ${CARD}`}>
              <p className="text-[13px] font-semibold text-slate-500">{l}</p>
              <p className={`mt-1 text-[24px] font-extrabold leading-tight tracking-[-0.02em] tabular-nums ${c}`}>{v}</p>
            </div>
          ))}
        </div>

        {labCounts.size > 1 && filter !== 'done' && (
          <div className="flex flex-wrap items-center gap-2">
            {[['', t('lab.allLabs'), everything.length] as const, ...[...labCounts].map(([id, e]) => [id, e.name, e.n] as const)].map(([id, name, n]) => (
              <button key={id || 'all'} type="button" onClick={() => setLabFilter(id)}
                className={`h-[34px] whitespace-nowrap rounded-[10px] border px-3.5 text-[13px] font-bold ${labFilter === id ? 'border-[#17212b] bg-[#17212b] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                {name} <span className={`ms-1 font-semibold ${labFilter === id ? 'text-white/60' : 'text-slate-400'}`}>{n}</span>
              </button>
            ))}
          </div>
        )}

        {showBalances && role !== 'receptionist' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className={`lg:col-span-8 ${CARD}`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">{t('lab.invoiceTitle')}</h3>
                  <p className="text-[11px] text-slate-500">{t('lab.invoiceHint2')}</p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {[0, 1].map((o) => (
                    <button key={o} type="button" onClick={() => setMonthOffset(o)}
                      className={`rounded-md px-3 py-1 text-[11px] font-medium ${monthOffset === o ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>{monthName(o)}</button>
                  ))}
                </div>
              </div>
              {invoice.isError && <ErrorNote error={invoice.error} onRetry={() => invoice.refetch()} />}
              {invoice.data?.length === 0 && <div className="p-8 text-center text-xs text-slate-500">{t('lab.invoiceNone')}</div>}
              {(invoice.data?.length ?? 0) > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] border-collapse text-start text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
                        <th className="px-5 py-2.5 text-start font-medium">{t('lab.labCol')}</th>
                        <th className="px-4 py-2.5 text-end font-medium">{t('lab.casesCol')}</th>
                        <th className="px-5 py-2.5 text-end font-medium">{t('lab.expected')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(invoice.data ?? []).map((r) => (
                        <tr key={r.lab_id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3"><Link to={`/labs/${r.lab_id}`} className="font-semibold text-slate-900 hover:text-teal-700">{r.lab_name}</Link></td>
                          <td className="px-4 py-3 text-end tabular-nums text-slate-700">{r.cases}</td>
                          <td className="px-5 py-3 text-end font-semibold tabular-nums text-slate-900">{money(r.expected)}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50/50">
                        <td className="px-5 py-3 font-semibold text-slate-900" colSpan={2}>{t('lab.expected')}</td>
                        <td className="px-5 py-3 text-end font-semibold tabular-nums text-slate-900">{money(expectedTotal)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className={`p-5 lg:col-span-4 ${CARD}`}>
              <h3 className="text-xs font-semibold text-slate-900">{t('lab.avgTurnaround')}</h3>
              <p className="mt-0.5 text-[11px] text-slate-500">{t('lab.turnaroundSub')}</p>
              {speed.length === 0 && <p className="mt-4 text-xs text-slate-500">{t('lab.noTurnaround')}</p>}
              <div className="mt-4 space-y-3.5">
                {speed.map((x) => (
                  <div key={x.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <Link to={`/labs/${x.id}`} className="font-medium text-slate-800 hover:text-teal-700">{x.name}</Link>
                      <span className="font-semibold tabular-nums text-teal-800">{t('lab.daysN', { n: x.avg })}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${x.avg > 5 ? 'bg-amber-500' : 'bg-teal-600'}`} style={{ width: `${(x.avg / slowest) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {update.isError && <ErrorNote error={update.error} />}

        {filter === 'done' ? (
          <div className={`p-5 ${CARD}`}>
            {q.isPending && <Skeleton rows={4} variant="list" />}
            {q.data?.length === 0 && <p className="text-center text-xs text-slate-500">{t('lab.empty.done')}</p>}
            {cases.length > 0 && <LabCaseList cases={cases} />}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">
            {board.isPending && <div className="col-span-full"><Skeleton rows={4} variant="cards" /></div>}
            {board.isError && <div className="col-span-full"><ErrorNote error={board.error} onRetry={() => board.refetch()} /></div>}
            {board.data && columns.map((col) => (
              <div key={col.id} className="flex min-h-[220px] flex-col gap-2.5 rounded-[14px] bg-[#eef0f4] p-2.5">
                <div className="flex items-center justify-between px-1.5 pt-1">
                  <span className="flex items-center gap-2 text-[13.5px] font-extrabold text-slate-900">
                    <span className="h-2 w-2 rounded-full" style={{ background: col.dot }} />{col.title}
                  </span>
                  <span className="text-[12px] font-bold tabular-nums text-slate-500">{col.items.length}</span>
                </div>
                {col.items.length === 0 ? (
                  <div className="px-2 py-6 text-center text-[12.5px] font-semibold text-slate-400">{t('lab.colEmpty')}</div>
                ) : col.items.map((c) => {
                  const st = stageOf(c)
                  const phone = c.lab_id ? labPhone.get(c.lab_id) : null
                  const chase = phone ? waMessage(phone, templates.labChase({
                    clinic: clinicName, description: c.description ?? '', patient: c.full_name ?? '', sentOn: c.sent_on ?? '', expectedOn: c.expected_on ?? '',
                  })) : null
                  const due = c.next_due ?? c.expected_on
                  const late = !!c.stage_late && col.id !== 'back' && col.id !== 'fitted'
                  const stripe = late ? '#c0392b' : col.dot
                  const chip = col.id === 'fitted'
                    ? ['bg-[#e6f6ee] text-[#13824b]', t('lab.chipDone')]
                    : late ? ['bg-[#fdeeee] text-[#c0392b]', t('lab.lateBy', { n: c.days_late ?? 0 })]
                    : c.received_on ? ['bg-[#e8f0fc] text-[#2463c9]', c.received_on === today ? t('lab.backToday') : t('lab.backOn', { date: day(c.received_on) })]
                    : due === today ? ['bg-[#fdf3e3] text-[#a4620a]', t('lab.dueToday')]
                    : due ? ['bg-[#eef0f2] text-[#5f6b76]', t('lab.dueOn', { date: day(due) })] : null
                  const btn = 'inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-[9px] bg-teal-700 px-3 text-[12.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-50'
                  return (
                    <div key={c.id} className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3" style={{ borderInlineStart: `3px solid ${stripe}` }}>
                      <div className="flex items-start justify-between gap-2">
                        <Link to={`/patients/${c.patient_id}`} className="min-w-0 text-[13.5px] font-bold text-teal-700 hover:text-teal-800">{c.full_name}</Link>
                        {chip && <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${chip[0]}`}>{chip[1]}</span>}
                      </div>
                      <p className="text-[13px] font-extrabold text-slate-900">
                        {c.description}{c.units ? ` · ${c.units} ${t('lab.unitsShort')}` : ''}{c.shade ? ` · ${c.shade}` : ''}
                      </p>
                      <p className="text-[12px] font-semibold text-slate-500">{[c.lab_name, c.doctor_name].filter(Boolean).join(' · ')}</p>
                      {c.at_risk && c.next_appointment_at && col.id !== 'fitted' && <p className="text-[11.5px] font-bold text-[#c0392b]">{t('lab.atRiskLine', { date: day(c.next_appointment_at), time: '' }).trim()}</p>}
                      {!c.doctor_name && <p className="text-[11.5px] font-bold text-[#c0392b]">{t('lab.noDoctorYet')}</p>}
                      <div className="flex items-center justify-between gap-2 pt-1.5">
                        <span className="text-[13px] font-extrabold tabular-nums text-slate-900">
                          {role !== 'receptionist' && c.lab_fee ? money(c.lab_fee) : ''}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {chase && ['at_lab', 'awaiting_tryin', 'awaiting_delivery', 'tryin_ready'].includes(st) && col.id !== 'fitted' && (
                            <a href={chase} target="_blank" rel="noreferrer" title={t('lab.askLab')} aria-label={t('lab.askLab')}
                              className="grid h-8 w-8 place-items-center rounded-[9px] border border-slate-200 text-[#0891b2] hover:bg-slate-50"><MessageSquare className="h-3.5 w-3.5" /></a>
                          )}
                          <button type="button" onClick={() => setEditing(c)} title={t('common.edit')} aria-label={t('common.edit')}
                            className="grid h-8 w-8 place-items-center rounded-[9px] border border-slate-200 text-slate-500 hover:bg-slate-50"><Pencil className="h-3.5 w-3.5" /></button>
                          {col.id === 'fitted' && c.fitted_on && <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[#13824b]"><CheckCircle2 className="h-3.5 w-3.5" />{day(c.fitted_on)}</span>}
                          {col.id !== 'fitted' && st === 'awaiting_tryin' && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { tryin_received_on: today })} className={btn}>
                              {t('lab.markTryinIn')}<ArrowRight className="h-3 w-3 rtl:rotate-180" />
                            </button>
                          )}
                          {col.id !== 'fitted' && st === 'tryin_ready' && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { tryin_done_on: today })} className={btn}>{t('lab.markTryinDone')}</button>
                          )}
                          {col.id !== 'fitted' && (st === 'at_lab' || st === 'awaiting_delivery') && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { received_on: today })} className={btn}>{t('lab.markReceived')}</button>
                          )}
                          {col.id !== 'fitted' && (st === 'received' || st === 'delivered') && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { fitted_on: today })} className={btn}>{t('lab.markFitted')}</button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && <LabCaseDialog editing={editing} onClose={() => setEditing(null)} />}
      {adding && <LabCaseDialog onClose={() => setAdding(false)} />}
      {newLab && (
        <Modal title={t('lab.addLab')} onClose={() => setNewLab(null)}>
          <form className="dialog-form" onSubmit={(e) => { e.preventDefault(); if (newLab.name.trim()) saveLab.mutate(newLab) }}>
            <label className="field"><span>{t('lab.newLabName')}</span>
              <input required autoFocus value={newLab.name} onChange={(e) => setNewLab({ ...newLab, name: e.target.value })} /></label>
            <label className="field"><span>{t('lab.newLabPhone')}</span>
              <input dir="ltr" inputMode="tel" value={newLab.phone} onChange={(e) => setNewLab({ ...newLab, phone: e.target.value })} /></label>
            {saveLab.isError && <ErrorNote error={saveLab.error} />}
            <div className="dialog-actions">
              <button type="submit" className="btn btn-primary" disabled={saveLab.isPending}>{t('common.save')}</button>
              <button type="button" className="btn" onClick={() => setNewLab(null)}>{t('common.cancel')}</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}
