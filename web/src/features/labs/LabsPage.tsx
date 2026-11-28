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
import { AlertTriangle, ArrowRight, CheckCircle2, MessageSquare, Pencil, Plus } from 'lucide-react'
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

  const CARD = 'rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
  const labPhone = new Map((labs.data ?? []).map((l) => [l.id, l.phone]))
  const all = board.data ?? []
  const stageOf = (c: LabCase) => (c.stage ?? 'at_lab') as string
  const columns = [
    { id: 'lab', title: t('lab.col.atLab'), tone: 'text-slate-900', items: all.filter((c) => !c.stage_late && ['at_lab', 'awaiting_tryin'].includes(stageOf(c))) },
    { id: 'tryin', title: t('lab.col.tryin'), tone: 'text-amber-800', items: all.filter((c) => !c.stage_late && ['tryin_ready', 'awaiting_delivery'].includes(stageOf(c))) },
    { id: 'back', title: t('lab.col.back'), tone: 'text-emerald-800', items: all.filter((c) => ['received', 'delivered'].includes(stageOf(c))) },
    { id: 'late', title: t('lab.col.late'), tone: 'text-red-700', items: all.filter((c) => c.stage_late && !['received', 'delivered'].includes(stageOf(c))) },
  ]
  const act = (c: LabCase, patch: Parameters<typeof updateCase>[1]) => update.mutate({ id: c.id!, patch })
  const today = todayLocal()

  return (
    <section className="page">
      <div className="tw space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">{counts.data ? t('lab.subtitle', { n: counts.data.open, late: counts.data.late }) : ''}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{t('lab.title')}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['open', 'done'] as const).map((f) => (
                <button key={f} type="button" onClick={() => setFilter(f)}
                  className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${(filter === 'done') === (f === 'done') ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>
                  {f === 'open' ? t('lab.viewBoard') : t('lab.chip.done', { n: counts.data?.done ?? '' })}
                </button>
              ))}
            </div>
            {role !== 'receptionist' && (
              <button type="button" onClick={() => setShowBalances((v) => !v)}
                className={`shrink-0 whitespace-nowrap rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${showBalances ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                {t('lab.invoiceTitle')}
              </button>
            )}
            <button type="button" onClick={() => setNewLab({ name: '', phone: '' })}
              className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
              {t('lab.addLab')}
            </button>
            <button type="button" onClick={() => setAdding(true)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white shadow-xs transition-colors hover:bg-teal-800">
              <Plus className="h-3.5 w-3.5" /><span>{t('lab.new')}</span>
            </button>
          </div>
        </div>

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
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
            {board.isPending && <div className="col-span-full"><Skeleton rows={4} variant="cards" /></div>}
            {board.isError && <div className="col-span-full"><ErrorNote error={board.error} onRetry={() => board.refetch()} /></div>}
            {board.data && columns.map((col) => (
              <div key={col.id} className={`flex flex-col ${CARD}`}>
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
                  <span className={`text-xs font-semibold ${col.tone}`}>{col.title}</span>
                  <span className="text-xs font-semibold tabular-nums text-slate-400">{col.items.length}</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {col.items.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">{t('lab.colEmpty')}</div>
                  ) : col.items.map((c) => {
                    const st = stageOf(c)
                    const phone = c.lab_id ? labPhone.get(c.lab_id) : null
                    const chase = phone ? waMessage(phone, templates.labChase({
                      clinic: clinicName, description: c.description ?? '', patient: c.full_name ?? '', sentOn: c.sent_on ?? '', expectedOn: c.expected_on ?? '',
                    })) : null
                    const due = c.next_due ?? c.expected_on
                    return (
                      <div key={c.id} className="space-y-3 p-4 text-xs transition-colors hover:bg-slate-50/60">
                        <div className="flex items-start justify-between gap-2">
                          <Link to={`/patients/${c.patient_id}`} className="text-start text-[13px] font-semibold text-slate-900 hover:text-teal-700">{c.full_name}</Link>
                          {c.shade && <span className="text-[11px] font-semibold text-slate-500">{c.shade}</span>}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-slate-700">
                          <span className="font-medium">{c.description}</span>
                          {c.units ? <span className="shrink-0 text-[11px] text-slate-500">{c.units} {t('lab.unitsShort')}</span> : null}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span>{c.lab_name}</span>
                          {c.stage_late
                            ? <span className="font-semibold text-red-600"><AlertTriangle className="me-1 inline h-3 w-3" />{t('lab.lateBy', { n: c.days_late ?? 0 })}</span>
                            : c.received_on ? <span>{c.received_on === today ? t('lab.backToday') : t('lab.backOn', { date: day(c.received_on) })}</span>
                            : due ? <span>{t('lab.dueOn', { date: day(due) })}</span> : null}
                        </div>
                        {c.at_risk && c.next_appointment_at && <p className="text-[11px] font-medium text-red-600">{t('lab.atRiskLine', { date: day(c.next_appointment_at), time: '' }).trim()}</p>}
                        {!c.doctor_name && <p className="text-[11px] font-medium text-red-600">{t('lab.noDoctorYet')}</p>}
                        {role !== 'receptionist' && c.lab_fee != null && c.lab_fee > 0 && (
                          <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px]">
                            <span className="text-slate-500">{t('lab.expected')}</span>
                            <span className="font-semibold tabular-nums text-slate-700">{money(c.lab_fee)}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          {st === 'awaiting_tryin' && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { tryin_received_on: today })}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
                              <span>{t('lab.markTryinIn')}</span><ArrowRight className="h-3 w-3 rtl:rotate-180" />
                            </button>
                          )}
                          {st === 'tryin_ready' && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { tryin_done_on: today })}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 font-medium text-white hover:bg-teal-800">
                              <CheckCircle2 className="h-3 w-3" /><span>{t('lab.markTryinDone')}</span>
                            </button>
                          )}
                          {(st === 'at_lab' || st === 'awaiting_delivery') && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { received_on: today })}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 font-medium text-white hover:bg-teal-800">
                              <CheckCircle2 className="h-3 w-3" /><span>{t('lab.markReceived')}</span>
                            </button>
                          )}
                          {(st === 'received' || st === 'delivered') && (
                            <button type="button" disabled={update.isPending} onClick={() => act(c, { fitted_on: today })}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-800 hover:bg-emerald-100">
                              <span>{t('lab.markFitted')}</span>
                            </button>
                          )}
                          {chase && !['received', 'delivered'].includes(st) && (
                            <a href={chase} target="_blank" rel="noreferrer" title={t('lab.askLab')} aria-label={t('lab.askLab')}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-teal-700">
                              <MessageSquare className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button type="button" onClick={() => setEditing(c)} title={t('common.edit')} aria-label={t('common.edit')}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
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
