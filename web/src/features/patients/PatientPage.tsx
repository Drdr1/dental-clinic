import { todayLocal } from '../../lib/dates'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { ageFrom, whatsappLink } from '../../lib/phone'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { PlanStatusBadge } from '../../components/PlanStatusBadge'
import { useMember } from '../auth/AuthProvider'
import { getPatientLedger } from '../payments/api'
import { InstallmentPlanCard } from '../payments/InstallmentPlanCard'
import { NewPlanDialog } from '../plans/NewPlanDialog'
import { PatientAppointments } from '../appointments/PatientAppointments'
import { PatientLabCases } from '../labs/PatientLabCases'
import { PatientForms } from '../forms/PatientForms'
import { PatientAllergies } from '../prescriptions/PatientAllergies'
import { PatientPrescriptions } from '../prescriptions/PatientPrescriptions'
import { SessionDialog } from '../sessions/SessionDialog'
import { getPatientFile } from './api'
import { Timeline } from './Timeline'
import { PatientNotes } from './PatientNotes'
import { ToothHistory } from './ToothHistory'
import { PatientFiles } from '../files/PatientFiles'
import { PatientForm } from './PatientForm'
import { PatientDangerZone } from './PatientDangerZone'
import { getClinicDoctors, getUpcomingForPatient } from '../appointments/api'
import { AppointmentDialog } from '../appointments/AppointmentDialog'
import { AlertTriangle, ArrowLeft, CalendarPlus, CreditCard, MessageSquare, MoreHorizontal, Stethoscope } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { AccountCard, CurrentPlanCard } from './PatientSummaryCards'

export function PatientPage() {
  const { id = '' } = useParams()
  const { t, money, date, time } = useI18n()

  const member = useMember()
  const { clinicId } = member
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<'plan' | 'visit' | 'dictate' | 'book' | 'edit' | 'archive' | null>(null)
  const [planTooth, setPlanTooth] = useState<number | null>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    if (!more) return
    const close = (e: MouseEvent) => { if (!(e.target as Element).closest('.user-menu')) setMore(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [more])
  const [tab, setTab] = useState<'overview' | 'treatment' | 'account' | 'files' | 'rx'>(
    () => (['treatment', 'account', 'files', 'rx'].includes(search.get('tab') ?? '') ? search.get('tab') : 'overview') as 'overview')
  const file = useQuery({ queryKey: ['patient', id], queryFn: () => getPatientFile(id), enabled: !!id })
  const upcoming = useQuery({ queryKey: ['appointments', id], queryFn: () => getUpcomingForPatient(id), enabled: !!id })
  const doctors = useQuery({ queryKey: ['clinic-doctors', clinicId], queryFn: () => getClinicDoctors(clinicId) })
  const lastVisit = useQuery({
    queryKey: ['last-visit', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('appointments').select('starts_at').eq('patient_id', id)
        .eq('status', 'done').order('starts_at', { ascending: false }).limit(1)
      if (error) throw error
      return data[0]?.starts_at ?? null
    },
    enabled: !!id,
  })
  const xrays = useQuery({
    queryKey: ['xray-count', id],
    queryFn: async () => {
      const { count, error } = await supabase.from('patient_files').select('id', { count: 'exact', head: true })
        .eq('patient_id', id).eq('kind', 'xray')
      if (error) throw error
      return count ?? 0
    },
    enabled: !!id,
  })
  const ledger = useQuery({
    queryKey: ['ledger', id],
    queryFn: () => getPatientLedger(id, clinicId),
    enabled: !!id,
  })

  if (file.isPending) return <section className="page"><Skeleton rows={4} variant="cards" /></section>
  if (file.isError) return <section className="page"><ErrorNote error={file.error} onRetry={() => file.refetch()} /></section>

  const { patient, plans, balances, perSession } = file.data
  if (!patient) {
    return (
      <section className="page">
        <p className="empty">{t('patient.notFound')}</p>
        <Link to="/patients">{t('common.back')}</Link>
      </section>
    )
  }

  const age = ageFrom(patient.date_of_birth)
  const today = todayLocal()
  const recallOverdue = !!patient.next_recall_due && patient.next_recall_due < today
  // Clinic rule: recall pauses during active treatment and restarts when the plan is completed.
  const inTreatment = plans.some((p) => p.status === 'active')
  const owed = balances.reduce((sum, b) => sum + (b.outstanding ?? 0), 0)
    + perSession.reduce((sum, b) => sum + (b.outstanding ?? 0), 0)
  // The headline: what the patient owes now, and how much of the open plans is paid.
  const owedNow = owed + perSession.reduce((sum, b) => sum + (b.owed_now ?? 0), 0)
  const planTotal = balances.reduce((sum, b) => sum + (b.net_total ?? 0), 0) + perSession.reduce((sum, b) => sum + (b.net_total ?? 0), 0)
  const planPaid = balances.reduce((sum, b) => sum + (b.total_paid ?? 0), 0) + perSession.reduce((sum, b) => sum + (b.paid ?? 0), 0)
  const paidPct = planTotal > 0 ? Math.min(100, Math.round((planPaid / planTotal) * 100)) : 0
  const nextAppointment = upcoming.data?.[0]
  const doctorName = doctors.data?.find((d) => d.user_id === patient?.primary_doctor_id)?.display_name

  return (
    <section className="page patient">
      <div className="tw rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex items-start gap-4">
              <Link to="/patients" title={t('patients.title')} aria-label={t('patients.title')}
                className="mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900">
                <ArrowLeft className="h-4 w-4 ltr:rotate-0 rtl:rotate-180" />
              </Link>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-teal-700 font-display text-sm font-semibold text-white">
                {initialsOf(patient.full_name)}
              </div>
              <div>
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <h1 className="text-xl font-semibold tracking-tight text-slate-900">{patient.full_name}</h1>
                  {age !== null && <>
                    <span className="text-slate-300">·</span>
                    <span className="text-xs font-medium text-slate-600">{t('patient.age', { n: age })}</span>
                  </>}
                  {patient.archived_at && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{t('archive.banner')}</span>}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span dir="ltr" className="font-mono tabular-nums text-slate-700">{patient.phone}</span>
                  <a href={whatsappLink(patient.whatsapp_phone ?? patient.phone)} target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900 hover:underline">
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>{t('patient.whatsapp')}</span>
                  </a>
                  {doctorName && <><span className="text-slate-300">·</span><span>{doctorName}</span></>}
                  <span className="text-slate-300">·</span>
                  <span>{t('patients.col.lastVisit')}: {lastVisit.data ? date(lastVisit.data) : t('patients.newPatient')}</span>
                  {nextAppointment && <><span className="text-slate-300">·</span>
                    <span className="font-medium text-teal-800">{t('patient.nextVisit')}: {date(nextAppointment.starts_at)} {time(nextAppointment.starts_at)}</span></>}
                  {patient.next_recall_due && <><span className="text-slate-300">·</span>
                    <span className={`font-mono tabular-nums ${recallOverdue ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>{t('patient.recallShort')}: {date(patient.next_recall_due)}</span></>}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              {planTotal > 0 && (
                <div className="text-end">
                  <span className="block text-[11px] font-medium text-slate-500">{t('patient.owesHead')}</span>
                  <span className={`font-display text-xl font-semibold tracking-tight tabular-nums ${owedNow > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {owedNow > 0 ? money(owedNow) : t('patient.settled')}
                  </span>
                  <div className="mt-1 flex items-center justify-end gap-2 text-[11px] text-slate-400">
                    <div className="h-1 w-20 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-emerald-600" style={{ width: `${paidPct}%` }} />
                    </div>
                    <span className="font-mono tabular-nums">{paidPct}%</span>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {member.role !== 'doctor' && (
                  <button type="button" onClick={() => setTab('account')}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-teal-800">
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>{t('patient.recordPayment')}</span>
                  </button>
                )}
                <button type="button" onClick={() => setDialog('visit')}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2.5 text-xs font-medium transition-colors ${member.role === 'doctor'
                    ? 'bg-teal-700 text-white hover:bg-teal-800' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                  <Stethoscope className="h-3.5 w-3.5" />
                  <span>{t('patient.newSession')}</span>
                </button>
                <button type="button" onClick={() => setDialog('book')}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                  <CalendarPlus className="h-3.5 w-3.5" />
                  <span>{t('patient.book')}</span>
                </button>
                <div className="user-menu relative">
                  <button type="button" aria-label={t('nav.more')} aria-expanded={more} onClick={() => setMore((v) => !v)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {more && (
                    <div className="absolute end-0 top-[calc(100%+6px)] z-20 grid min-w-[190px] rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-lg" role="menu">
                      <a role="menuitem" className="rounded-lg px-3 py-2 hover:bg-slate-50 lg:hidden" href={`tel:${patient.phone}`}>{t('patient.call')}</a>
                      <button role="menuitem" className="rounded-lg px-3 py-2 text-start hover:bg-slate-50" onClick={() => { setMore(false); setDialog('dictate') }}>{t('patient.dictate')}</button>
                      <button role="menuitem" className="rounded-lg px-3 py-2 text-start hover:bg-slate-50" onClick={() => { setMore(false); setDialog('edit') }}>{t('patientForm.edit')}</button>
                      <button role="menuitem" className="rounded-lg px-3 py-2 text-start hover:bg-slate-50" onClick={() => { setMore(false); setDialog('plan') }}>{t('plan.new')}</button>
                      <button role="menuitem" className="rounded-lg px-3 py-2 text-start text-red-600 hover:bg-red-50" onClick={() => { setMore(false); setDialog('archive') }}>{t('archive.action')}</button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {(patient.medical_alerts || (patient.allergy_groups ?? []).length > 0) && (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50/80 px-4 py-2.5 text-xs text-red-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span className="font-semibold">{t('patient.medicalHead')}</span>
              <span>{[patient.medical_alerts, (patient.allergy_groups ?? []).length > 0 ? t('patient.allergyGroups', { n: (patient.allergy_groups ?? []).length }) : null].filter(Boolean).join(' · ')}</span>
            </div>
          )}

          {(plans.some((p) => p.consent_signed) || (xrays.data ?? 0) > 0 || (recallOverdue && !inTreatment) || patient.source) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
              {plans.some((p) => p.consent_signed) && <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600">{t('patient.contractSigned')}</span>}
              {(xrays.data ?? 0) > 0 && <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600">{t('patient.xrays', { n: xrays.data ?? 0 })}</span>}
              {recallOverdue && !inTreatment && <span className="rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-800">{t('patient.recallDueChip')}</span>}
              {patient.source && <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600">{t('patient.cameFrom')}: {t(`source.${patient.source}` as Parameters<typeof t>[0])}</span>}
            </div>
          )}
        </div>

        <div className="flex items-center gap-6 overflow-x-auto border-t border-slate-100 px-5 sm:px-6" role="tablist">
          {(['overview', 'treatment', 'account', 'files', 'rx'] as const).map((k) => {
            const active = tab === k
            const n = k === 'treatment' ? plans.length : null
            return (
              <button key={k} type="button" role="tab" aria-selected={active} onClick={() => setTab(k)}
                className={`relative shrink-0 whitespace-nowrap py-3.5 text-xs font-medium transition-colors ${active ? 'font-semibold text-teal-800' : 'text-slate-500 hover:text-slate-900'}`}>
                {t(`tab.${k}` as Parameters<typeof t>[0])}{n ? ` (${n})` : ''}
                {active && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-t-full bg-teal-700" />}
              </button>
            )
          })}
        </div>
      </div>

      <div className="patient-grid">
        {tab === 'overview' && (
          <>
            <div className="panel-wide"><ToothHistory patientId={id} onAddForTooth={(tooth) => {
              // The plan the work belongs in: one under way first, then one proposed, then a draft,
              // newest first. A plan on instalments is left alone (new work would change a signed
              // schedule), so the tooth goes into a new plan instead.
              const rank = { active: 0, presented: 1, draft: 2 } as Record<string, number>
              const onSchedule = new Set(balances.map((b) => b.treatment_plan_id))
              const target = plans
                .filter((p) => p.treatment_plan_id && p.status && p.status in rank && !onSchedule.has(p.treatment_plan_id))
                .sort((a, b) => rank[a.status!] - rank[b.status!]
                  || (b.accepted_at ?? b.presented_at ?? '').localeCompare(a.accepted_at ?? a.presented_at ?? ''))[0]
              if (target?.treatment_plan_id) navigate(`/plans/${target.treatment_plan_id}?tooth=${tooth}`)
              else { setPlanTooth(tooth); setDialog('plan') }
            }} /></div>
            <div className="panel-wide split-2">
              <CurrentPlanCard plans={plans} />
              <AccountCard balances={balances} perSession={perSession} onPay={() => setTab('account')}
                nextInstallment={(ledger.data?.installments ?? []).filter((r) => (r.remaining ?? 0) > 0 && r.due_date)
                  .sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''))[0] ?? null} />
            </div>
          </>
        )}

        {tab === 'treatment' && (
          <>
            <PatientAppointments patient={{
              id: patient.id, full_name: patient.full_name, phone: patient.phone, medical_alerts: patient.medical_alerts,
            }} />

            <PatientNotes patientId={id} initial={patient.notes} />

            <section className="panel panel-wide">
              <div className="panel-head">
                <h2>{t('timeline.title')}</h2>
                <span className="head-actions">
                  <button className="btn" onClick={() => setDialog('visit')}>{t('session.titleVisit')}</button>
                  <button className="btn" onClick={() => setDialog('plan')}>{t('plan.new')}</button>
                </span>
              </div>
              <Timeline patientId={id} />
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>{t('patient.plans')}</h2>
                <button className="btn" onClick={() => setDialog('plan')}>{t('plan.new')}</button>
              </div>
              {plans.length === 0 && <p className="muted">{t('patient.plansEmpty')}</p>}
              <ul className="plan-list">
                {plans.map((p) => (
                  <li key={p.treatment_plan_id}>
                    <div className="plan-line">
                      <Link to={`/plans/${p.treatment_plan_id}`} className="plan-title row-link">{p.title}</Link>
                      <PlanStatusBadge status={p.status} />
                    </div>
                    <div className="plan-sub">
                      <span>{money(p.net_total)}</span>
                      <span className={p.consent_signed ? 'ok-text' : 'muted'}>
                        {p.consent_signed ? t('patient.consentSigned') : t('patient.consentMissing')}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <PatientLabCases patient={{
              id: patient.id, full_name: patient.full_name, phone: patient.phone, medical_alerts: patient.medical_alerts,
            }} />
          </>
        )}

        {tab === 'account' && (
          <section className="panel panel-wide">
            <h2>{t('patient.balance')}</h2>
            {balances.length === 0 && perSession.length === 0 && <p className="muted">{t('patient.balanceEmpty')}</p>}
            {perSession.length > 0 && (
              <div className="plan-card">
                <h3>{t('patient.perSessionTitle')}</h3>
                <ul className="work-list">
                  {perSession.map((b) => (
                    <li key={b.treatment_plan_id}>
                      <div>
                        <Link to={`/plans/${b.treatment_plan_id}`} className="row-link">{b.title}</Link>
                        <p className="muted">{t('patient.perSessionPaid', { paid: money(b.paid), total: money(b.net_total) })}</p>
                      </div>
                      <div className="work-meta">
                        <div className="num">
                          <strong className={(b.outstanding ?? 0) > 0 ? '' : 'muted'}>
                            {(b.outstanding ?? 0) > 0 ? t('patient.owesNow', { amount: money(b.outstanding) }) : t('patient.nothingOwed')}
                          </strong>
                          <p className="muted small">{t('patient.planLeft', { amount: money(b.plan_remaining) })}</p>
                        </div>
                        <Link className="btn btn-small" to={`/plans/${b.treatment_plan_id}`}>{t('pay.open')}</Link>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {ledger.isError && <ErrorNote error={ledger.error} onRetry={() => ledger.refetch()} />}
            {balances.map((b) => (
              <InstallmentPlanCard
                key={b.installment_plan_id}
                summary={b}
                planTitle={plans.find((p) => p.treatment_plan_id === b.treatment_plan_id)?.title ?? ''}
                patientId={id}
                schedule={(ledger.data?.installments ?? []).filter((r) => r.installment_plan_id === b.installment_plan_id)}
                payments={(ledger.data?.payments ?? []).filter((p) => p.installment_plan_id === b.installment_plan_id)}
                staffNames={ledger.data?.staffNames ?? new Map()}
              />
            ))}
          </section>
        )}

        {tab === 'rx' && (
          <section className="panel panel-wide"><PatientAllergies patientId={patient.id} groups={patient.allergy_groups ?? []} /></section>
        )}
        {tab === 'rx' && (
          <PatientPrescriptions patient={{
            id: patient.id, full_name: patient.full_name, medical_alerts: patient.medical_alerts,
            allergy_groups: patient.allergy_groups ?? [],
          }} />
        )}

        {tab === 'files' && (
          <>
            <PatientFiles patientId={id} />
            <PatientForms patient={{
              id: patient.id, full_name: patient.full_name, phone: patient.phone, whatsapp_phone: patient.whatsapp_phone,
            }} />
          </>
        )}
      </div>

      {dialog === 'archive' && (
        <PatientDangerZone patientId={id} archived={!!patient.archived_at} onClose={() => setDialog(null)} />
      )}
      {dialog === 'edit' && (
        <PatientForm onClose={() => setDialog(null)} patient={{
          id: patient.id, full_name: patient.full_name, phone: patient.phone, whatsapp_phone: patient.whatsapp_phone,
          gender: patient.gender, date_of_birth: patient.date_of_birth, medical_alerts: patient.medical_alerts,
          source: patient.source, source_note: patient.source_note, payer_id: patient.payer_id,
          primary_doctor_id: patient.primary_doctor_id,
          recall_interval_months: patient.recall_interval_months,
          national_id: patient.national_id, address: patient.address,
        }} />
      )}
      {dialog === 'plan' && <NewPlanDialog patientId={id} tooth={planTooth} onClose={() => { setDialog(null); setPlanTooth(null) }} />}
      {(dialog === 'visit' || dialog === 'dictate') && (
        <SessionDialog patientId={id} plan={null} dictate={dialog === 'dictate'} onClose={() => setDialog(null)} />
      )}
      {dialog === 'book' && (
        <AppointmentDialog onClose={() => setDialog(null)} initial={{
          patient: { id: patient.id, full_name: patient.full_name, phone: patient.phone, medical_alerts: patient.medical_alerts },
        }} />
      )}
    </section>
  )
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/)
  return (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')
}
