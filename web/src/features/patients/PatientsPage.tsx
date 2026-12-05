import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { useDebounced } from '../../lib/useDebounced'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { AlertTriangle, CircleDollarSign, Download, MessageCircle, Plus, Search } from 'lucide-react'
import { whatsappLink } from '../../lib/phone'
import { getClinicDoctors } from '../appointments/api'
import {
  listPatients, PAGE_SIZE, patientCounts, searchMyPatients,
  type ListedPatient, type PatientFilter,
} from './api'
import { PatientForm } from './PatientForm'

const FILTERS: PatientFilter[] = ['all', 'overdue', 'alerts', 'new', 'recall']

function ageOf(dob: string | null) {
  if (!dob) return null
  const d = new Date(dob), now = new Date()
  let age = now.getFullYear() - d.getFullYear()
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age--
  return age >= 0 && age < 130 ? age : null
}
const sameDay = (iso: string) => new Date(iso).toDateString() === new Date().toDateString()

export function PatientsPage() {
  const { clinicId, role, userId } = useMember()
  const { t, money, date, time } = useI18n()
  const navigate = useNavigate()
  const isDoctor = role === 'doctor'
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState<PatientFilter>('all')
  const [page, setPage] = useState(0)
  const [showArchived, setShowArchived] = useState(false)
  // ?new=1 from the top bar's "مريض جديد" opens the form straight away.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (!params.get('new')) return
    setAdding(true)
    setParams({}, { replace: true })
  }, [params, setParams])
  const q = useDebounced(search)
  useEffect(() => { setPage(0) }, [q, filter, showArchived])

  const list = useQuery({
    queryKey: ['patients', clinicId, q, filter, showArchived, page, role],
    // Doctors see only their own patients; owner and reception see everyone.
    queryFn: async (): Promise<{ rows: ListedPatient[]; total: number }> => {
      if (!isDoctor) return listPatients(clinicId, { q, filter, archived: showArchived, page })
      const mine = await searchMyPatients(clinicId, userId, q)
      return {
        total: mine.length,
        rows: mine.map((p) => ({ ...p, date_of_birth: null, primary_doctor_id: userId, created_at: '', lastVisit: null, nextAppointment: null })),
      }
    },
    placeholderData: keepPreviousData,
  })
  const counts = useQuery({ queryKey: ['patient-counts', clinicId], queryFn: () => patientCounts(clinicId), enabled: !isDoctor })
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId), enabled: !isDoctor })
  const doctorName = new Map((doctors.data ?? []).map((d) => [d.user_id, d.display_name]))

  const total = list.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  async function exportCsv() {
    // Everything matching the current filter, not just this page. A BOM so Excel reads the Arabic.
    const all = await listPatients(clinicId, { q, filter, archived: showArchived, page: 0, pageSize: 5000 })
    const head = [t('patients.col.patient'), t('patients.col.phone'), t('doc.doctor'), t('patients.col.lastVisit'), t('patients.col.next'), t('patients.col.balance')]
    const cell = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = all.rows.map((p) => [
      p.full_name, p.phone, (p.primary_doctor_id && doctorName.get(p.primary_doctor_id)) || '',
      p.lastVisit ? p.lastVisit.slice(0, 10) : '', p.nextAppointment ? p.nextAppointment.slice(0, 16).replace('T', ' ') : '',
      p.outstanding,
    ].map(cell).join(','))
    const blob = new Blob(['﻿' + [head.map(cell).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `patients-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const CARD = 'rounded-[14px] border border-slate-200 bg-white'
  const initials = (n: string) => { const w = n.trim().split(/\s+/); return (w[0]?.[0] ?? '') + (w[1]?.[0] ?? '') }
  const owedTotal = (list.data?.rows ?? []).reduce((s, p) => s + (p.outstanding ?? 0), 0)

  const TINTS = [['#eceafd', '#4338ca'], ['#e8f0fc', '#2463c9'], ['#f2eefc', '#7c5cd6'], ['#fdf3e3', '#a4620a'], ['#fdeeee', '#c0392b'], ['#e5f6f4', '#0f766e']]
  const tint = (id: string) => TINTS[[...id].reduce((h, c) => h + c.charCodeAt(0), 0) % TINTS.length]
  const TH = 'px-5 py-3 text-start text-[11px] font-bold uppercase tracking-[.06em] text-slate-400'

  return (
    <section className="page">
      <div className="tw space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-slate-900">{t('patients.title')}</h1>
            <p className="mt-0.5 text-[13px] font-semibold text-slate-500">
              <span className="tabular-nums">{counts.data?.all ?? total}</span> {t('patients.activeRecords')}
              {!isDoctor && owedTotal > 0 && <> · {t('patients.receivableOnPage')} <span className="tabular-nums text-[#c0392b]">{money(owedTotal)}</span></>}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
            <div className="relative min-w-0 flex-1 sm:w-80 sm:flex-none">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder={t('patients.filterList')} aria-label={t('patients.filterList')}
                className="h-10 w-full rounded-[10px] border border-slate-200 bg-white pe-3 ps-10 text-[13.5px] font-medium text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none" />
            </div>
            {!isDoctor && (
              <button type="button" onClick={exportCsv}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13.5px] font-bold text-slate-900 hover:bg-slate-50">
                <Download className="h-4 w-4 text-slate-500" /><span className="hidden sm:inline">{t('patients.export')}</span>
              </button>
            )}
            <button type="button" onClick={() => setAdding(true)}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
              <Plus className="h-4 w-4" strokeWidth={2.4} /><span>{t('patients.add')}</span>
            </button>
          </div>
        </div>

        {!isDoctor && (
          <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {FILTERS.map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)}
                className={`h-[34px] shrink-0 whitespace-nowrap rounded-[10px] border px-3.5 text-[13px] font-bold transition-colors ${filter === f ? 'border-[#17212b] bg-[#17212b] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                {t(`patients.filter.${f}`)}{counts.data ? <span className={`ms-1.5 font-semibold ${filter === f ? 'text-white/60' : 'text-slate-400'}`}>{counts.data[f]}</span> : null}
              </button>
            ))}
            <label className="ms-1 flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-slate-500">
              <input type="checkbox" className="accent-teal-700" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              <span>{t('archive.show')}</span>
            </label>
          </div>
        )}

        {list.isError && <ErrorNote error={list.error} onRetry={() => list.refetch()} />}

        <div className={`overflow-hidden ${CARD}`}>
          {list.isPending && <div className="p-5"><Skeleton rows={6} variant="table" /></div>}
          {list.data && (
            <div className="divide-y divide-slate-100 md:hidden">
              {list.data.rows.length === 0 && <p className="px-4 py-10 text-center text-[13px] font-semibold text-slate-500">{q.trim() ? t('patients.noResults', { q: q.trim() }) : t('patients.empty')}</p>}
              {list.data.rows.map((p) => {
                const [bg, fg] = tint(p.id)
                return (
                  <Link key={p.id} to={`/patients/${p.id}`} className="flex items-center gap-3 px-4 py-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[13px] font-extrabold" style={{ background: bg, color: fg }}>{initials(p.full_name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate text-[14.5px] font-bold text-slate-900">
                        {p.full_name}{p.medical_alerts && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d97706]" />}
                      </span>
                      <span className="block truncate text-[12.5px] font-semibold text-slate-500">
                        {p.nextAppointment ? `${t('patients.col.next')}: ${sameDay(p.nextAppointment) ? `${t('today.today')} ${time(p.nextAppointment)}` : date(p.nextAppointment)}` : (p.phone)}
                      </span>
                    </span>
                    {!isDoctor && p.outstanding > 0 && <span className={`shrink-0 text-[13px] font-extrabold tabular-nums ${p.overdueCount > 0 ? 'text-[#c0392b]' : 'text-slate-900'}`}>{money(p.outstanding)}</span>}
                  </Link>
                )
              })}
            </div>
          )}
          {list.data && (
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[820px] border-collapse text-start">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className={TH}>{t('patients.col.patient')}</th>
                    <th className={TH}>{t('patients.col.phone')}</th>
                    {!isDoctor && <th className={TH}>{t('doc.doctor')}</th>}
                    {!isDoctor && <th className={TH}>{t('patients.col.lastVisit')}</th>}
                    <th className={TH}>{t('patients.col.next')}</th>
                    {!isDoctor && <th className={`${TH} text-end`}>{t('patients.col.balance')}</th>}
                    <th className={`${TH} text-end`}>{t('patients.col.flags')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.data.rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center text-[13px] font-semibold text-slate-500">
                        {q.trim() ? t('patients.noResults', { q: q.trim() }) : filter === 'all' ? t('patients.empty') : t('patients.noneInFilter')}
                      </td>
                    </tr>
                  ) : list.data.rows.map((p) => {
                    const age = ageOf(p.date_of_birth)
                    const doc = p.primary_doctor_id ? doctorName.get(p.primary_doctor_id) : null
                    const [bg, fg] = tint(p.id)
                    const isNew = p.created_at && Date.now() - Date.parse(p.created_at) < 30 * 86_400_000 && !p.lastVisit
                    return (
                      <tr key={p.id} onClick={() => navigate(`/patients/${p.id}`)} className="cursor-pointer text-[13.5px] font-semibold transition-colors hover:bg-slate-50">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-extrabold" style={{ background: bg, color: fg }}>{initials(p.full_name)}</span>
                            <div className="min-w-0">
                              <Link to={`/patients/${p.id}`} onClick={(e) => e.stopPropagation()} className="block truncate text-[14px] font-bold text-teal-700 hover:text-teal-800">
                                {p.full_name}
                                {p.archived_at && <span className="ms-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-500">{t('archive.badge')}</span>}
                              </Link>
                              <span className="block text-[12px] font-semibold text-slate-400">
                                {[age !== null ? t('patients.age', { n: age }) : null, isNew ? t('patients.newBadge') : null].filter(Boolean).join(' · ') || ' '}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 tabular-nums text-slate-700" dir="ltr">{p.phone}</td>
                        {!isDoctor && <td className="whitespace-nowrap px-5 py-3 text-slate-700">{doc ?? <span className="text-slate-400">—</span>}</td>}
                        {!isDoctor && (
                          <td className="whitespace-nowrap px-5 py-3 text-slate-500">
                            {p.lastVisit ? (sameDay(p.lastVisit) ? t('today.today') : date(p.lastVisit)) : '—'}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-5 py-3 font-bold text-slate-900">
                          {p.nextAppointment ? (sameDay(p.nextAppointment) ? `${t('today.today')} ${time(p.nextAppointment)}` : date(p.nextAppointment)) : <span className="font-semibold text-slate-400">—</span>}
                        </td>
                        {!isDoctor && (
                          <td className="whitespace-nowrap px-5 py-3 text-end font-extrabold tabular-nums">
                            {p.outstanding > 0
                              ? <span className={p.overdueCount > 0 ? 'text-[#c0392b]' : 'text-slate-900'}>{money(p.outstanding)}</span>
                              : <span className="font-semibold text-slate-400">—</span>}
                          </td>
                        )}
                        <td className="px-5 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-2">
                            {p.medical_alerts && <span title={p.medical_alerts}><AlertTriangle className="h-4 w-4 text-[#d97706]" aria-label={p.medical_alerts} /></span>}
                            {!isDoctor && p.overdueCount > 0 && <span title={t('patients.overdue', { n: p.overdueCount })}><CircleDollarSign className="h-4 w-4 text-[#dc2626]" aria-label={t('patients.overdue', { n: p.overdueCount })} /></span>}
                            <a href={whatsappLink(p.phone)} target="_blank" rel="noreferrer" title={t('patient.whatsapp')} aria-label={t('patient.whatsapp')}
                              className="text-[#0891b2] hover:opacity-70"><MessageCircle className="h-4 w-4" /></a>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {list.data && total > 0 && !isDoctor && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-[13px] font-semibold">
              <span className="text-slate-500">{t('patients.showing', { from: page * PAGE_SIZE + 1, to: Math.min(total, (page + 1) * PAGE_SIZE), total })}</span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}
                  className="h-8 rounded-[9px] border border-slate-200 px-3 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40">{t('patients.prev')}</button>
                <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}
                  className="h-8 rounded-[9px] border border-slate-200 px-3 font-bold text-slate-900 hover:bg-slate-50 disabled:opacity-40">{t('patients.next')}</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {adding && <PatientForm onClose={() => setAdding(false)} />}
    </section>
  )
}
