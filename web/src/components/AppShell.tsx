import { useEffect, useState, type ComponentType } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  Banknote, BarChart3, Calendar, Clock, FlaskConical, LogOut, Menu, Package, PieChart, Plus, Search,
  Settings, Sparkles, Stethoscope, Users, X,
} from 'lucide-react'
import { useAuth, useFeature, useMember } from '../features/auth/AuthProvider'
import { useI18n } from '../i18n'
import { supabase } from '../lib/supabase'
import { todayLocal } from '../lib/dates'
import { dayRange } from '../features/appointments/time'
import { QuickSearch } from './QuickSearch'
import { SubscriptionBanner } from './SubscriptionBanner'

function openQuickSearch() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
}

/** The Dentano mark: a white tooth on a teal tile. */
export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className="shrink-0" aria-hidden="true">
      <rect width="28" height="28" rx="7" fill="#0F766E" />
      <path
        d="M9.5 8.5C7.6 8.5 6.5 10.2 6.8 12.6C7.1 15 8.2 18.8 9.4 20.4C10 21.2 10.9 21 11.4 19.8L12.6 16.8C13 15.9 15 15.9 15.4 16.8L16.6 19.8C17.1 21 18 21.2 18.6 20.4C19.8 18.8 20.9 15 21.2 12.6C21.5 10.2 20.4 8.5 18.5 8.5C17 8.5 15.6 9.4 14 9.4C12.4 9.4 11 8.5 9.5 8.5Z"
        fill="white"
      />
    </svg>
  )
}

type NavItem = {
  to: string
  label: string
  icon: ComponentType<{ className?: string }>
  count?: number
  alert?: boolean
  hidden?: boolean
}

export function AppShell() {
  const member = useMember()
  const logo = useQuery({
    queryKey: ['clinic-logo', member.clinicId],
    queryFn: async () =>
      (await supabase.from('clinics').select('logo_url').eq('id', member.clinicId).single()).data?.logo_url ?? null,
    staleTime: 300_000,
  })
  // Live counts beside the menu: who is in the clinic now, patients, and what is waiting.
  const counts = useQuery({
    queryKey: ['nav-counts', member.clinicId],
    queryFn: async () => {
      const today = todayLocal()
      const { from, to } = dayRange(today)
      const head = { count: 'exact' as const, head: true }
      const [waiting, patients, labs, low] = await Promise.all([
        supabase.from('appointments').select('id', head).eq('clinic_id', member.clinicId)
          .gte('starts_at', from).lt('starts_at', to).in('status', ['arrived', 'in_session']),
        supabase.from('patients').select('id', head).eq('clinic_id', member.clinicId).is('archived_at', null),
        supabase.from('lab_case_status').select('id', head).eq('clinic_id', member.clinicId)
          .is('received_on', null).is('cancelled_at', null).lt('expected_on', today),
        supabase.from('material_stock').select('id', head).eq('clinic_id', member.clinicId).eq('is_low', true),
      ])
      return { waiting: waiting.count ?? 0, patients: patients.count ?? 0, labs: labs.count ?? 0, low: low.count ?? 0 }
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  })
  const { signOut } = useAuth()
  const { t, lang, setLang } = useI18n()
  const isOwner = member.role === 'owner'
  const isDoctor = member.role === 'doctor'
  const hasLabs = useFeature('labs')
  const hasMaterials = useFeature('materials')
  const hasAssistant = useFeature('assistant')
  const canCash = isOwner || member.role === 'receptionist'

  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const path = location.pathname
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the phone menu after navigating
  useEffect(() => { setMenuOpen(false) }, [path])

  const c = counts.data
  const nav: NavItem[] = [
    { to: '/today', label: t('nav.today'), icon: Clock, count: c?.waiting },
    { to: '/appointments', label: t('nav.appointments'), icon: Calendar },
    { to: '/patients', label: t('nav.patients'), icon: Users, count: c?.patients },
    { to: '/labs', label: t('nav.labs'), icon: FlaskConical, count: c?.labs || undefined, alert: !!c?.labs, hidden: !hasLabs },
    { to: '/materials', label: t('nav.materials'), icon: Package, count: c?.low || undefined, alert: !!c?.low, hidden: !hasMaterials },
    { to: '/assistant', label: t('nav.assistant'), icon: Sparkles, hidden: !hasAssistant },
    { to: '/cash', label: t('nav.cash'), icon: Banknote, hidden: !canCash },
    { to: '/finance', label: t('nav.finance'), icon: PieChart, hidden: !isOwner },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3, hidden: !isOwner },
    { to: '/doctors', label: t('nav.doctors'), icon: Stethoscope, hidden: !isOwner },
    { to: '/settings', label: t('nav.settings'), icon: Settings, hidden: !isOwner },
  ]
  const shown = nav.filter((n) => !n.hidden)
  const current = shown.find((n) => path === n.to || path.startsWith(`${n.to}/`))
    ?? (path.startsWith('/plans') ? shown.find((n) => n.to === '/patients') : undefined)
  const title = path === '/today' || path === '/' ? t('shell.todayTitle') : current?.label ?? ''
  const clinicName = member.clinicName || t('appName')

  const bottom = [
    shown.find((n) => n.to === '/today'),
    shown.find((n) => n.to === '/patients'),
    shown.find((n) => n.to === '/labs') ?? shown.find((n) => n.to === '/appointments'),
    isDoctor ? shown.find((n) => n.to === '/materials') : shown.find((n) => n.to === '/cash'),
  ].filter((n): n is NavItem => !!n)

  const mark = logo.data
    ? <img src={logo.data} alt="" className="h-[26px] w-[26px] shrink-0 rounded-[7px] bg-white object-cover" />
    : <BrandMark />

  return (
    <div className="min-h-screen bg-[#F5F7F8] text-slate-900">
      <div className="flex min-h-screen">
        {/* Sidebar (desktop) */}
        <aside className="tw no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-[#0C161A] text-slate-300 lg:flex">
          <Link to="/today" className="flex h-16 items-center gap-2.5 border-b border-white/[0.07] px-5">
            {mark}
            <span className="truncate font-display text-[15px] font-semibold tracking-tight text-white">{clinicName}</span>
          </Link>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
            {shown.map((item) => {
              const Icon = item.icon
              const active = item === current
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-start text-[13px] font-medium whitespace-nowrap transition-all duration-150 ${
                    active ? 'bg-teal-500/15 text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-400' : 'text-slate-500'}`} />
                    <span>{item.label}</span>
                  </span>
                  {item.count !== undefined && (
                    <span className={`font-mono text-[11px] tabular-nums ${
                      item.alert ? 'font-semibold text-amber-400' : active ? 'text-teal-300' : 'text-slate-500'
                    }`}>
                      {item.count}
                    </span>
                  )}
                </NavLink>
              )
            })}
          </nav>

          <div className="space-y-3 border-t border-white/[0.07] p-4">
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-100">{member.displayName}</p>
                <p className="truncate text-[11px] text-slate-400">{t(`role.${member.role}`)}</p>
              </div>
              <button type="button" onClick={signOut} title={t('nav.signOut')} aria-label={t('nav.signOut')}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white">
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* Slide-over menu (phone) */}
        {menuOpen && (
          <div className="tw fixed inset-0 z-50 flex lg:hidden">
            <div className="w-64 overflow-y-auto bg-[#0C161A] p-4 text-slate-200 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                <div className="flex min-w-0 items-center gap-2">
                  {mark}
                  <span className="truncate font-display text-sm font-semibold text-white">{clinicName}</span>
                </div>
                <button type="button" onClick={() => setMenuOpen(false)} className="rounded-md p-1 text-slate-400 hover:text-white" aria-label={t('common.close')}>
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {shown.map((item) => {
                  const Icon = item.icon
                  return (
                    <NavLink key={item.to} to={item.to}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-start text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white">
                      <Icon className="h-4 w-4 text-teal-400" />
                      <span className="flex-1">{item.label}</span>
                      {item.count !== undefined && <span className={`font-mono text-[11px] ${item.alert ? 'text-amber-400' : 'text-slate-500'}`}>{item.count}</span>}
                    </NavLink>
                  )
                })}
              </nav>
              <div className="mt-6 space-y-3 border-t border-white/10 pt-4">
                <div className="min-w-0 px-1">
                  <p className="truncate text-xs font-medium text-slate-100">{member.displayName}</p>
                  <p className="truncate text-[11px] text-slate-400">{t(`role.${member.role}`)}</p>
                </div>
                <button type="button" onClick={signOut}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white">
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{t('nav.signOut')}</span>
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-950/50 backdrop-blur-[1px]" onClick={() => setMenuOpen(false)} />
          </div>
        )}

        {/* Main */}
        <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
          <header className="tw no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/95 px-5 backdrop-blur-xs sm:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <button type="button" onClick={() => setMenuOpen(true)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label={t('nav.more')}>
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <span className="hidden whitespace-nowrap text-slate-400 sm:inline">{clinicName}</span>
                <span className="hidden text-slate-300 sm:inline">/</span>
                <span className="truncate font-display text-sm font-semibold text-slate-900">{title}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <button type="button" onClick={openQuickSearch} className="relative hidden w-64 md:block">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <span className="block w-full rounded-lg border border-slate-200 bg-slate-50/70 py-2 pe-3 ps-8 text-start text-xs text-slate-400 transition-colors hover:border-teal-600">
                  {t('shell.search')}
                </span>
              </button>

              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-xs">
                <button type="button" onClick={() => setLang('en')}
                  className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}>
                  EN
                </button>
                <button type="button" onClick={() => setLang('ar')}
                  className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${lang === 'ar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}>
                  عربي
                </button>
              </div>

              <button type="button" onClick={() => navigate('/appointments?new=1')}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white shadow-xs transition-colors hover:bg-teal-800">
                <Plus className="h-3.5 w-3.5" />
                <span>{t('shell.newAppointment')}</span>
              </button>
            </div>
          </header>

          <main className="content mx-auto w-full max-w-[1400px] flex-1">
            <SubscriptionBanner />
            <Outlet />
          </main>
        </div>
      </div>

      {/* Bottom bar (phone) */}
      <nav className="tw no-print fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-slate-200 bg-white px-2 pb-[env(safe-area-inset-bottom)] lg:hidden">
        {bottom.map((item) => {
          const Icon = item.icon
          const active = item === current
          return (
            <NavLink key={item.to} to={item.to}
              className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1 text-[10px] font-medium ${active ? 'text-teal-700' : 'text-slate-500'}`}>
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
      </nav>

      <QuickSearch />
    </div>
  )
}
