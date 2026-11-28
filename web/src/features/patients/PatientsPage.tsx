import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { useDebounced } from '../../lib/useDebounced'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { Download, MessageSquare, Plus, Search } from 'lucide-react'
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

  const CARD = 'rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
  const initials = (n: string) => { const w = n.trim().split(/\s+/); return (w[0]?.[0] ?? '') + (w[1]?.[0] ?? '') }
  const owedTotal = (list.data?.rows ?? []).reduce((s, p) => s + (p.outstanding ?? 0), 0)

  return (
    <section className="page">
      <div className="tw space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{t('patients.title')}</h1>
            <p className="mt-1 text-xs text-slate-500">
              <span className="font-mono font-medium tabular-nums text-slate-700">{counts.data?.all ?? total}</span>{' '}
              {t('patients.activeRecords')}
              {!isDoctor && owedTotal > 0 && <>
                <span className="mx-2 text-slate-300">·</span>
                {t('patients.receivableOnPage')}{' '}
                <span className="font-semibold tabular-nums text-red-600">{money(owedTotal)}</span>
              </>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!isDoctor && (
              <button type="button" onClick={exportCsv}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                <Download className="h-3.5 w-3.5" />
                <span>{t('patients.export')}</span>
              </button>
            )}
            <button type="button" onClick={() => setAdding(true)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white shadow-xs transition-colors hover:bg-teal-800">
              <Plus className="h-3.5 w-3.5" />
              <span>{t('patients.add')}</span>
            </button>
          </div>
        </div>

        <div className={`flex flex-wrap items-center justify-between gap-3 p-4 ${CARD}`}>
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder={t('patients.filterList')} aria-label={t('patients.filterList')}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-2 pe-3 ps-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none" />
          </div>
          {!isDoctor && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                {FILTERS.map((f) => (
                  <button key={f} type="button" onClick={() => setFilter(f)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${filter === f ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>
                    {t(`patients.filter.${f}`)}{counts.data ? <span className="ms-1 font-mono text-[11px] text-slate-400">{counts.data[f]}</span> : null}
                  </button>
                ))}
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-500">
                <input type="checkbox" className="accent-teal-700" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                <span>{t('archive.show')}</span>
              </label>
            </div>
          )}
        </div>

        {list.isError && <ErrorNote error={list.error} onRetry={() => list.refetch()} />}

        <div className={`overflow-hidden ${CARD}`}>
          {list.isPending && <div className="p-5"><Skeleton rows={6} variant="table" /></div>}
          {list.data && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
                    <th className="px-5 py-3 text-start font-medium">{t('patients.col.patient')}</th>
                    <th className="px-5 py-3 text-start font-medium">{t('patients.col.phone')}</th>
                    {!isDoctor && <th className="px-5 py-3 text-start font-medium">{t('doc.doctor')}</th>}
                    {!isDoctor && <th className="px-5 py-3 text-start font-medium">{t('patients.col.lastVisit')}</th>}
                    <th className="px-5 py-3 text-start font-medium">{t('patients.col.alerts')}</th>
                    <th className="px-5 py-3 text-end font-medium">{t('patients.col.owed')}</th>
                    <th className="px-5 py-3 text-end font-medium">{t('patients.col.action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.data.rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                        {q.trim() ? t('patients.noResults', { q: q.trim() }) : filter === 'all' ? t('patients.empty') : t('patients.noneInFilter')}
                      </td>
                    </tr>
                  ) : list.data.rows.map((p) => {
                    const age = ageOf(p.date_of_birth)
                    const doc = p.primary_doctor_id ? doctorName.get(p.primary_doctor_id) : null
                    return (
                      <tr key={p.id} onClick={() => navigate(`/patients/${p.id}`)} className="cursor-pointer transition-colors hover:bg-slate-50/80">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 font-display text-[11px] font-semibold text-slate-700">
                              {initials(p.full_name)}
                            </div>
                            <div>
                              <div className="text-[13px] font-semibold text-slate-900">
                                {p.full_name}
                                {p.archived_at && <span className="ms-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">{t('archive.badge')}</span>}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {[age !== null ? t('patients.age', { n: age }) : null,
                                  p.overdueCount > 0 ? null : p.created_at && Date.now() - Date.parse(p.created_at) < 30 * 86_400_000 && !p.lastVisit ? t('patients.newBadge') : null,
                                  p.nextAppointment ? `${t('patients.col.next')}: ${sameDay(p.nextAppointment) ? `${t('today.today')} ${time(p.nextAppointment)}` : date(p.nextAppointment)}` : null,
                                ].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 font-mono tabular-nums text-slate-700" dir="ltr">{p.phone}</td>
                        {!isDoctor && (
                          <td className="px-5 py-3.5">
                            {doc ? (
                              <div className="flex items-center gap-2">
                                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-50 text-[10px] font-semibold text-teal-800">{initials(doc.replace(/^د\.\s*/, ''))}</span>
                                <span className="whitespace-nowrap text-slate-700">{doc}</span>
                              </div>
                            ) : <span className="text-slate-400">—</span>}
                          </td>
                        )}
                        {!isDoctor && (
                          <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">
                            {p.lastVisit ? (sameDay(p.lastVisit) ? t('today.today') : date(p.lastVisit)) : <span className="text-slate-400">{t('patients.newPatient')}</span>}
                          </td>
                        )}
                        <td className="px-5 py-3.5">
                          {p.medical_alerts
                            ? <span className="font-medium text-red-600">! {p.medical_alerts}</span>
                            : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-end font-semibold tabular-nums">
                          {p.outstanding > 0
                            ? <span className={p.overdueCount > 0 ? 'text-red-600' : 'text-slate-800'}>
                                {money(p.outstanding)}
                                {p.overdueCount > 0 && <span className="ms-1.5 rounded bg-red-50 px-1.5 py-0.5 font-sans text-[10px] font-medium text-red-700">{t('patients.overdue', { n: p.overdueCount })}</span>}
                              </span>
                            : <span className="text-emerald-700">{t('patient.settled')}</span>}
                        </td>
                        <td className="px-5 py-3.5 text-end" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-2">
                            <a href={whatsappLink(p.phone)} target="_blank" rel="noreferrer" title={t('patient.whatsapp')} aria-label={t('patient.whatsapp')}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-teal-700">
                              <MessageSquare className="h-3.5 w-3.5" />
                            </a>
                            <Link to={`/patients/${p.id}`}
                              className="whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:bg-teal-50/50 hover:text-teal-800">
                              {t('patients.openFile')}
                            </Link>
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
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs">
              <span className="text-slate-500">{t('patients.showing', { from: page * PAGE_SIZE + 1, to: Math.min(total, (page + 1) * PAGE_SIZE), total })}</span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">{t('patients.prev')}</button>
                <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">{t('patients.next')}</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {adding && <PatientForm onClose={() => setAdding(false)} />}
    </section>
  )
}
