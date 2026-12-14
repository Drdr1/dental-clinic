import { useEffect, useState, type ComponentType } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  Banknote, BarChart3, Calendar, FileText, FlaskConical, Home, LayoutGrid, LogOut, Menu, Package, Plus, Receipt, Search,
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
      <rect width="28" height="28" rx="7" fill="#4338CA" />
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
  icon: ComponentType<{ className?: string; strokeWidth?: number }>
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
  type Group = { label: string; items: NavItem[] }
  const groups: Group[] = [
    { label: t('nav.groupClinic'), items: [
      { to: '/today', label: t('nav.today'), icon: LayoutGrid, count: c?.waiting || undefined },
      { to: '/appointments', label: t('nav.calendar'), icon: Calendar },
      { to: '/patients', label: t('nav.patients'), icon: Users },
      { to: '/labs', label: t('nav.labs'), icon: FlaskConical, count: c?.labs || undefined, alert: !!c?.labs, hidden: !hasLabs },
      { to: '/referrals', label: t('nav.referrals'), icon: FileText, hidden: member.role === 'receptionist' },
      { to: '/assistant', label: t('nav.assistant'), icon: Sparkles, hidden: !hasAssistant },
    ] },
    { label: t('nav.groupMoney'), items: [
      { to: '/cash', label: t('nav.cash'), icon: Banknote, hidden: !canCash },
      { to: '/finance', label: t('nav.finance'), icon: Receipt, hidden: !isOwner },
      { to: '/materials', label: t('nav.materials'), icon: Package, count: c?.low || undefined, alert: !!c?.low, hidden: !hasMaterials },
    ] },
    { label: t('nav.groupTeam'), items: [
      { to: '/doctors', label: t('nav.doctors'), icon: Stethoscope, hidden: !isOwner },
      { to: '/reports', label: t('nav.reports'), icon: BarChart3, hidden: !isOwner },
      { to: '/settings', label: t('nav.settings'), icon: Settings, hidden: !isOwner },
    ] },
  ].map((g) => ({ ...g, items: g.items.filter((n) => !n.hidden) })).filter((g) => g.items.length > 0)
  const shown = groups.flatMap((g) => g.items)
  const current = shown.find((n) => path === n.to || path.startsWith(`${n.to}/`))
    ?? (path.startsWith('/plans') ? shown.find((n) => n.to === '/patients') : undefined)
  const clinicName = member.clinicName || t('appName')
  const initials = (member.displayName || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

  const bottom: NavItem[] = [
    { to: '/today', label: t('nav.home'), icon: Home },
    { to: '/appointments', label: t('nav.calendar'), icon: Calendar },
    { to: '/patients', label: t('nav.patients'), icon: Users },
  ]

  const mark = logo.data
    ? <img src={logo.data} alt="" className="h-8 w-8 shrink-0 rounded-[9px] bg-white object-cover" />
    : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-teal-700 text-[15px] font-extrabold text-white">{clinicName.trim()[0]?.toUpperCase()}</span>

  const navList = (
    <nav className="flex flex-1 flex-col gap-[18px] overflow-y-auto">
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-0.5">
          <p className="px-2.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-[.1em] text-slate-400">{g.label}</p>
          {g.items.map((item) => {
            const Icon = item.icon
            const active = item === current
            return (
              <NavLink key={item.to} to={item.to}
                className={`flex items-center gap-2.5 rounded-[10px] px-2.5 py-[9px] text-[14px] whitespace-nowrap transition-colors ${
                  active ? 'bg-teal-100 font-bold text-teal-700' : 'font-semibold text-slate-700 hover:bg-slate-50'
                }`}>
                <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-teal-700' : 'text-slate-500'}`} strokeWidth={1.8} />
                <span className="flex-1">{item.label}</span>
                {item.count !== undefined && (
                  <span className={`rounded-md px-1.5 py-px text-[11px] font-bold tabular-nums ${
                    item.alert ? 'bg-[#fdeeee] text-[#c0392b]' : 'bg-slate-100 text-slate-500'}`}>{item.count}</span>
                )}
              </NavLink>
            )
          })}
        </div>
      ))}
    </nav>
  )

  const userBox = (
    <div className="flex items-center gap-2.5 border-t border-slate-100 px-1.5 pt-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-100 text-[12px] font-extrabold text-teal-700">{initials}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-bold text-slate-900">{member.displayName}</p>
        <p className="truncate text-[11.5px] font-medium text-slate-500">{t(`role.${member.role}`)}</p>
      </div>
      <button type="button" onClick={signOut} title={t('nav.signOut')} aria-label={t('nav.signOut')}
        className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700">
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#f5f5fa] text-slate-900">
      <div className="flex min-h-screen">
        {/* Sidebar (desktop) */}
        <aside className="tw no-print sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col gap-[18px] border-e border-slate-200 bg-white px-3.5 py-5 lg:flex">
          <Link to="/today" className="flex items-center gap-2.5 px-2">
            {mark}
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-extrabold leading-tight text-slate-900">{clinicName}</span>
              <span className="block truncate text-[11.5px] font-medium text-slate-500">{t('appName')}</span>
            </span>
          </Link>
          {navList}
          {userBox}
        </aside>

        {/* Slide-over menu (phone) */}
        {menuOpen && (
          <div className="tw fixed inset-0 z-50 flex lg:hidden">
            <div className="flex w-[260px] flex-col gap-[18px] overflow-y-auto bg-white px-3.5 py-5 shadow-2xl">
              <div className="flex items-center justify-between gap-2 px-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  {mark}
                  <span className="truncate text-[15px] font-extrabold text-slate-900">{clinicName}</span>
                </div>
                <button type="button" onClick={() => setMenuOpen(false)} className="rounded-md p-1 text-slate-400 hover:text-slate-800" aria-label={t('common.close')}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              {navList}
              <div className="flex items-center rounded-[10px] border border-slate-200 bg-slate-50 p-0.5 text-[13px]">
                <button type="button" onClick={() => setLang('en')}
                  className={`flex-1 rounded-lg px-2.5 py-1.5 font-bold ${lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}>EN</button>
                <button type="button" onClick={() => setLang('ar')}
                  className={`flex-1 rounded-lg px-2.5 py-1.5 font-bold ${lang === 'ar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}>عربي</button>
              </div>
              {userBox}
            </div>
            <div className="flex-1 bg-slate-900/40" onClick={() => setMenuOpen(false)} />
          </div>
        )}

        {/* Main */}
        <div className="flex min-w-0 flex-1 flex-col pb-[76px] lg:pb-0">
          <header className="tw no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 sm:px-[26px]">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Link to="/today" className="flex min-w-0 items-center gap-2 lg:hidden">
                {mark}
                <span className="truncate text-[15px] font-extrabold text-slate-900">{clinicName}</span>
              </Link>
              <button type="button" onClick={openQuickSearch} className="relative hidden w-full max-w-[400px] md:block">
                <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <span className="block w-full rounded-[10px] bg-slate-50 py-2.5 pe-3 ps-10 text-start text-[13.5px] font-medium text-slate-400 transition-colors hover:bg-slate-100">
                  {t('shell.search')}
                </span>
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <button type="button" onClick={openQuickSearch} className="grid h-10 w-10 place-items-center rounded-[10px] border border-slate-200 bg-white text-slate-700 md:hidden" aria-label={t('shell.search')}>
                <Search className="h-[18px] w-[18px]" />
              </button>
              <div className="hidden items-center rounded-[10px] border border-slate-200 bg-white p-0.5 text-[12.5px] sm:flex">
                <button type="button" onClick={() => setLang('en')}
                  className={`rounded-lg px-2.5 py-1.5 font-bold ${lang === 'en' ? 'bg-teal-100 text-teal-700' : 'text-slate-500 hover:text-slate-800'}`}>EN</button>
                <button type="button" onClick={() => setLang('ar')}
                  className={`rounded-lg px-2.5 py-1.5 font-bold ${lang === 'ar' ? 'bg-teal-100 text-teal-700' : 'text-slate-500 hover:text-slate-800'}`}>عربي</button>
              </div>
              <button type="button" onClick={() => navigate('/appointments?new=1')}
                className="hidden h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-teal-700 px-4 text-[13.5px] font-bold text-white transition-colors hover:bg-teal-800 sm:inline-flex">
                <Plus className="h-4 w-4" strokeWidth={2.4} />
                <span>{t('shell.newAppointment')}</span>
              </button>
              <span className="hidden h-10 w-10 place-items-center rounded-full bg-teal-100 text-[13px] font-extrabold text-teal-700 lg:grid" title={member.displayName}>{initials}</span>
            </div>
          </header>

          <main className="content mx-auto w-full max-w-[1400px] flex-1">
            <SubscriptionBanner />
            <Outlet />
          </main>
        </div>
      </div>

      {/* Bottom tabs (phone) */}
      <nav className="tw no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white pt-2 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
        {bottom.map((item) => {
          const Icon = item.icon
          const active = item.to === current?.to
          return (
            <NavLink key={item.to} to={item.to}
              className={`flex flex-col items-center gap-1 text-[11px] font-bold ${active ? 'text-teal-700' : 'text-slate-400'}`}>
              <Icon className="h-[22px] w-[22px]" strokeWidth={1.8} />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
        <button type="button" onClick={() => setMenuOpen(true)}
          className={`flex flex-col items-center gap-1 text-[11px] font-bold ${current && !bottom.some((b) => b.to === current.to) ? 'text-teal-700' : 'text-slate-400'}`}>
          <Menu className="h-[22px] w-[22px]" strokeWidth={1.8} />
          <span>{t('nav.more')}</span>
        </button>
      </nav>

      <QuickSearch />
    </div>
  )
}
