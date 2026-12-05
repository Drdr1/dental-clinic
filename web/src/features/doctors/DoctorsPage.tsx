import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import type { MessageKey } from '../../i18n/en'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { Plus } from 'lucide-react'
import { monthRange } from './range'
import { getAttribution, getDoctors, type Doctor } from './api'
import { PayoutDialog } from './DoctorDialogs'
import { getSettings, getTeam, updateMember } from '../settings/api'
import { AddStaffDialog, PasswordDialog } from '../settings/TeamSection'

const BASIS: Record<string, MessageKey> = {
  work: 'doc.basis.work', collection: 'doc.basis.collection', net_lab: 'doc.basis.net_lab', clinic_income: 'doc.basis.clinic_income',
}

/** Doctors as cards with this month's numbers, and the reception team under them. */
export function DoctorsPage() {
  const { clinicId, role, userId } = useMember()
  const { t, money, lang } = useI18n()
  const qc = useQueryClient()
  const owner = role === 'owner'
  const range = monthRange(0)
  const [adding, setAdding] = useState<null | 'doctor' | 'receptionist'>(null)
  const [paying, setPaying] = useState<Doctor | null>(null)
  const [resetting, setResetting] = useState<{ id: string; name: string } | null>(null)
  const q = useQuery({ queryKey: ['doctors', clinicId, range], queryFn: () => getDoctors(clinicId, range.from, range.to), enabled: owner })
  const team = useQuery({ queryKey: ['team', clinicId], queryFn: () => getTeam(clinicId), enabled: owner })
  const settings = useQuery({ queryKey: ['settings', clinicId], queryFn: () => getSettings(clinicId), enabled: owner, select: (d) => d.clinic })
  // Income against what reached a doctor: if these differ, some patient has no doctor.
  const check = useQuery({
    queryKey: ['doctor-attribution', clinicId, range],
    queryFn: () => getAttribution(clinicId, range.from, range.to), enabled: owner,
  })
  const toggle = useMutation({
    mutationFn: (a: { userId: string; active: boolean }) => updateMember(clinicId, a.userId, { active: a.active }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['team'] }); qc.invalidateQueries({ queryKey: ['doctors'] }) },
  })

  if (!owner) return <section className="page"><p className="empty">{t('doc.ownerOnly')}</p></section>

  const doctors = (q.data ?? []).filter((d) => d.role !== 'receptionist')
  const reception = (team.data ?? []).filter((m) => m.role === 'receptionist')
  const basis = BASIS[settings.data?.commission_basis ?? 'work'] ?? BASIS.work

  const todayDow = new Date().getDay()
  const WEEK = [6, 0, 1, 2, 3, 4, 5]
  const dayName = (d: number) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'short' }).format(new Date(2026, 10, 1 + d))
  const TINTS = [['#eceafd', '#4338ca'], ['#e8f0fc', '#2463c9'], ['#f2eefc', '#7c5cd6'], ['#fdf3e3', '#a4620a'], ['#fdeeee', '#c0392b'], ['#e5f6f4', '#0f766e']]
  const ini = (n: string) => n.replace(/^د\.\s*|^Dr\.?\s*/i, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  const TH = 'whitespace-nowrap px-4 py-3 text-start text-[11px] font-bold uppercase tracking-[.06em] text-slate-400'
  const working = doctors.filter((d) => d.active && (d.work_days ?? []).includes(todayDow)).length + reception.filter((m) => m.active).length
  const maxWork = Math.max(1, ...doctors.map((d) => d.work_value))

  return (
    <section className="page">
      <div className="tw space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-slate-900">{t('doc.titleV2')}</h1>
            <p className="mt-0.5 text-[13px] font-semibold text-slate-500">
              {t('doc.workingToday', { n: working, of: doctors.filter((d) => d.active).length + reception.filter((m) => m.active).length })} · {t('doc.teamCount', { d: doctors.filter((d) => d.active).length, r: reception.filter((m) => m.active).length })}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => setAdding('receptionist')}
              className="h-10 rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13.5px] font-bold text-slate-900 hover:bg-slate-50">{t('doc.addReception')}</button>
            <button type="button" onClick={() => setAdding('doctor')}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
              <Plus className="h-4 w-4" strokeWidth={2.4} />{t('doc.addDoctor')}
            </button>
          </div>
        </div>

        {q.isPending && <Skeleton rows={3} variant="table" />}
        {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}
        {team.isError && <ErrorNote error={team.error} onRetry={() => team.refetch()} />}
        {toggle.isError && <ErrorNote error={toggle.error} />}

        <div className="overflow-hidden rounded-[14px] border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <thead><tr className="border-b border-slate-200">
                <th className={TH}>{t('team.name')}</th>
                <th className={TH}>{t('doc.patientsN')}</th>
                <th className={TH}>{t('doc.monthSessions')}</th>
                <th className={TH}>{t('doc.work')}</th>
                <th className={`${TH} text-end`}>{t('doc.shareThisMonth')}</th>
                <th className={`${TH} text-end`}>{t('doc.owedToHim')}</th>
                <th className={`${TH} text-end`}>{t('mat.status')}</th>
                <th className={TH} />
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {doctors.map((d, i) => {
                  const balance = Math.round((d.earned_all_time - d.paid_all_time) * 100) / 100
                  const [bg, fg] = TINTS[i % TINTS.length]
                  const onToday = (d.work_days ?? []).includes(todayDow)
                  return (
                    <tr key={d.user_id} className={`text-[13.5px] font-semibold ${d.active ? '' : 'opacity-55'}`}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-extrabold" style={{ background: bg, color: fg }}>{ini(d.display_name)}</span>
                          <div className="min-w-0">
                            <Link to={`/doctors/${d.user_id}`} className="block font-bold text-slate-900 hover:text-teal-700">{d.display_name}</Link>
                            <span className="block max-w-[260px] truncate text-[12px] font-semibold text-slate-500">
                              {[d.specialty || t('role.doctor'), d.role === 'owner' ? t('doc.isOwner') : null, t('doc.percentOf', { p: d.percent, basis: t(basis) })].filter(Boolean).join(' · ')}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-extrabold tabular-nums text-slate-900">{d.patients}</td>
                      <td className="px-4 py-3 font-extrabold tabular-nums text-slate-900">{d.sessions}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-700" style={{ width: `${(d.work_value / maxWork) * 100}%` }} /></div>
                          <span className="whitespace-nowrap font-extrabold tabular-nums text-slate-900">{money(d.work_value)}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-end font-extrabold tabular-nums text-slate-900">{money(d.earned)}</td>
                      <td className={`whitespace-nowrap px-4 py-3 text-end font-extrabold tabular-nums ${balance > 0 ? 'text-slate-900' : 'text-slate-400'}`}>{money(Math.max(0, balance))}</td>
                      <td className="px-4 py-3 text-end">
                        {!d.active ? <span className="rounded-md bg-[#eef0f2] px-2 py-0.5 text-[11.5px] font-bold text-[#5f6b76]">{t('team.inactive')}</span>
                          : onToday ? <span className="rounded-md bg-[#e6f6ee] px-2 py-0.5 text-[11.5px] font-bold text-[#13824b]">{t('doc.onDuty')}</span>
                          : <span className="rounded-md bg-[#eef0f2] px-2 py-0.5 text-[11.5px] font-bold text-[#5f6b76]">{t('doc.offToday')}</span>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link to={`/doctors/${d.user_id}`} className="inline-flex h-8 items-center whitespace-nowrap rounded-[9px] border border-slate-200 px-2.5 text-[12px] font-bold text-slate-700 hover:bg-slate-50">{t('doc.statement')}</Link>
                          <button type="button" disabled={balance <= 0} onClick={() => setPaying(d)}
                            className="h-8 whitespace-nowrap rounded-[9px] bg-teal-700 px-3 text-[12px] font-bold text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400">{t('doc.payDue')}</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {reception.map((m, i) => (
                  <tr key={m.user_id} className={`text-[13.5px] font-semibold ${m.active ? '' : 'opacity-55'}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-extrabold" style={{ background: TINTS[(i + 3) % TINTS.length][0], color: TINTS[(i + 3) % TINTS.length][1] }}>{ini(m.display_name)}</span>
                        <div className="min-w-0">
                          <span className="block font-bold text-slate-900">{m.display_name}</span>
                          <span className="block text-[12px] font-semibold text-slate-500" dir="auto">{t('role.receptionist')} · {m.email}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-400">—</td><td className="px-4 py-3 text-slate-400">—</td><td className="px-4 py-3 text-slate-400">—</td>
                    <td className="px-4 py-3 text-end text-slate-400">—</td><td className="px-4 py-3 text-end text-slate-400">—</td>
                    <td className="px-4 py-3 text-end">
                      <span className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11.5px] font-bold ${m.active ? 'bg-[#e6f6ee] text-[#13824b]' : 'bg-[#eef0f2] text-[#5f6b76]'}`}>{m.active ? t('doc.onDuty') : t('team.inactive')}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button type="button" onClick={() => setResetting({ id: m.user_id, name: m.display_name })}
                          className="h-8 whitespace-nowrap rounded-[9px] border border-slate-200 px-2.5 text-[12px] font-bold text-slate-700 hover:bg-slate-50">{t('doc.changePassword')}</button>
                        {m.user_id !== userId && (
                          <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate({ userId: m.user_id, active: !m.active })}
                            className={`h-8 whitespace-nowrap rounded-[9px] border px-2.5 text-[12px] font-bold ${m.active ? 'border-red-200 text-[#c0392b] hover:bg-red-50' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                            {m.active ? t('doc.suspend') : t('team.activate')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {check.data && check.data.unattributed > 0 && (
          <p className="text-[13px] font-semibold text-[#a4620a]">{t('doc.unattributed', { amount: money(check.data.unattributed), n: check.data.orphan_payments })}</p>
        )}

        {doctors.length > 0 && (
          <div className="rounded-[14px] border border-slate-200 bg-white p-5">
            <h2 className="text-[15px] font-extrabold text-slate-900">{t('doc.roster')}</h2>
            <div className="mt-3 overflow-x-auto">
              <div className="grid min-w-[640px] gap-1.5" style={{ gridTemplateColumns: '140px repeat(7, minmax(0, 1fr))' }}>
                <span />
                {WEEK.map((d) => <span key={d} className={`pb-1 text-center text-[12px] font-bold ${d === todayDow ? 'text-teal-700' : 'text-slate-400'}`}>{dayName(d)}</span>)}
                {doctors.filter((d) => d.active).map((d) => (
                  <div key={d.user_id} className="contents">
                    <span className="truncate py-1.5 text-[13px] font-bold text-slate-900">{d.display_name}</span>
                    {WEEK.map((w) => {
                      const on = (d.work_days ?? []).includes(w)
                      return (
                        <span key={w} className={`grid h-8 place-items-center rounded-lg text-[12px] font-bold ${on ? 'bg-teal-100 text-teal-700' : 'bg-slate-50 text-slate-400'} ${w === todayDow ? 'ring-[1.5px] ring-teal-700' : ''}`}>
                          {on ? t('doc.rosterOn') : t('doc.rosterOff')}
                        </span>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {adding && <AddStaffDialog initialRole={adding} onClose={() => setAdding(null)} />}
      {paying && <PayoutDialog doctor={paying} range={range} onClose={() => setPaying(null)} />}
      {resetting && <PasswordDialog userId={resetting.id} name={resetting.name} onClose={() => setResetting(null)} />}
    </section>
  )
}
