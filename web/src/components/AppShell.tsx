import { useEffect, useState, type ComponentType } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import {
  BarChart3, Box, Calendar, FileText, Home, LogOut, Menu, Package, PanelRightClose, PanelRightOpen, Plus, Search,
  Settings, Sparkles, Users, Wallet, X,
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

/** The Dentano tooth mark (from the v4 design). Inherits the text colour. */
export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-19 -20 44 40" className="shrink-0" aria-hidden="true">
      <path fill="currentColor" fillRule="evenodd"
        d="M0 -14Q15 -21 22 -12T20 12Q14 21 10 7L6 1Q2 -2 0 7Q-4 20 -9 13Q-17 0 -14 -10Q-10 -19 0 -14Z M1 -7Q17 -11 14 2L11 6Q8 -4 1 -2Z" />
    </svg>
  )
}

function Wordmark({ size = 25, className = '' }: { size?: number; className?: string }) {
  return (
    <span dir="ltr" className={`inline-flex items-center gap-1 text-[23px] font-bold tracking-[-1px] ${className}`}>
      <BrandMark size={size} />
      <b className="font-bold">dentano</b>
    </span>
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
  const clinic = useQuery({
    queryKey: ['clinic-card', member.clinicId],
    queryFn: async () =>
      (await supabase.from('clinics').select('logo_url, address').eq('id', member.clinicId).single()).data,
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
  const [slim, setSlim] = useState(() => {
    try { return localStorage.getItem('dentano.slim') === '1' } catch { return false }
  })
  const toggleSlim = () => setSlim((v) => {
    try { localStorage.setItem('dentano.slim', v ? '0' : '1') } catch { /* private mode */ }
    return !v
  })
  const navigate = useNavigate()
  const location = useLocation()
  const path = location.pathname
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close the phone menu after navigating
  useEffect(() => { setMenuOpen(false) }, [path])

  const c = counts.data
  type Group = { label: string; items: NavItem[] }
  const groups: Group[] = [
    { label: t('nav.groupClinic'), items: [
      { to: '/today', label: t('nav.today'), icon: Home, count: c?.waiting || undefined },
      { to: '/appointments', label: t('nav.calendar'), icon: Calendar },
      { to: '/patients', label: t('nav.patients'), icon: Users },
      { to: '/labs', label: t('nav.labs'), icon: Box, count: c?.labs || undefined, alert: !!c?.labs, hidden: !hasLabs },
      { to: '/materials', label: t('nav.materials'), icon: Package, count: c?.low || undefined, alert: !!c?.low, hidden: !hasMaterials },
      { to: '/referrals', label: t('nav.referrals'), icon: FileText, hidden: member.role === 'receptionist' },
    ] },
    { label: t('nav.groupMoney'), items: [
      { to: '/cash', label: t('nav.cash'), icon: Wallet, hidden: !canCash },
      { to: '/finance', label: t('nav.finance'), icon: BarChart3, hidden: !isOwner },
      { to: '/reports', label: t('nav.reports'), icon: BarChart3, hidden: !isOwner },
    ] },
    { label: t('nav.groupTeam'), items: [
      { to: '/doctors', label: t('nav.doctors'), icon: Users, hidden: !isOwner },
      { to: '/settings', label: t('nav.settings'), icon: Settings, hidden: !isOwner },
      { to: '/assistant', label: t('nav.assistant'), icon: Sparkles, hidden: !hasAssistant },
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

  const logoUrl = clinic.data?.logo_url
  const city = clinic.data?.address?.split(/[،,\n]/)[0]?.trim()

  const navList = (compact: boolean) => (
    <nav className="no-scrollbar flex flex-1 flex-col overflow-y-auto">
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-1">
          {compact
            ? <span className="mx-auto my-2.5 h-px w-8 bg-[#2a4060]" />
            : <p className="flex min-h-[28px] items-end px-3 pb-1 pt-3 text-[12px] font-bold text-[#afc6df]">{g.label}</p>}
          {g.items.map((item) => {
            const Icon = item.icon
            const active = item === current
            return (
              <NavLink key={item.to} to={item.to} title={compact ? item.label : undefined}
                className={`relative flex min-h-[44px] items-center gap-2.5 rounded-[9px] text-[14px] font-semibold whitespace-nowrap transition-colors ${
                  compact ? 'justify-center px-0' : 'px-3'
                } ${active
                  ? 'bg-[#234875] text-white rtl:shadow-[inset_3px_0_0_#7fb4ea] ltr:shadow-[inset_-3px_0_0_#7fb4ea]'
                  : 'text-[#dbe7f3] hover:bg-[#234875] hover:text-white'}`}>
                <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={1.9} />
                {!compact && <span className="flex-1">{item.label}</span>}
                {item.count !== undefined && (compact
                  ? <span className={`absolute end-2 top-2 h-2 w-2 rounded-full ${item.alert ? 'bg-[#f08a8f]' : 'bg-[#7fb4ea]'}`} />
                  : <span className={`rounded-md px-1.5 py-px text-[11px] font-bold tabular-nums ${
                      item.alert ? 'bg-[#5b2a38] text-[#ffc9cc]' : 'bg-[#193658] text-[#cfe2f6]'}`}>{item.count}</span>)}
              </NavLink>
            )
          })}
        </div>
      ))}
    </nav>
  )

  const userBox = (compact: boolean) => (
    <div className={`mt-2 flex items-center gap-2.5 border-t border-[#334d6d] pt-[15px] ${compact ? 'justify-center px-0' : 'px-1'}`}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#eaf2fc] text-[14px] font-bold text-[#115bab]" title={member.displayName}>{initials}</span>
      {!compact && <>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold text-white">{member.displayName}</p>
          <p className="truncate text-[12px] text-[#afc6df]">{t(`role.${member.role}`)}</p>
        </div>
        <button type="button" onClick={signOut} title={t('nav.signOut')} aria-label={t('nav.signOut')}
          className="shrink-0 rounded-lg p-2 text-[#afc6df] transition-colors hover:bg-[#234875] hover:text-white">
          <LogOut className="h-4 w-4" />
        </button>
      </>}
    </div>
  )

  const clinicCard = (
    <div className="flex items-center gap-2.5 rounded-[9px] bg-[#193658] p-[13px]">
      {logoUrl && <img src={logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-white object-cover" />}
      <div className="min-w-0">
        <p className="truncate text-[14px] font-bold text-white">{clinicName}</p>
        {city && <p className="truncate text-[12px] text-[#afc6df]">{city}</p>}
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#f3f7fa] text-[#142a3c]">
      <div className="flex min-h-screen">
        {/* Sidebar (desktop) */}
        <aside className={`tw no-print sticky top-0 hidden h-screen shrink-0 flex-col bg-[#102748] px-3 pb-4 lg:flex ${slim ? 'w-[72px]' : 'w-[216px]'}`}>
          <div className={`mb-3 flex min-h-[74px] items-center border-b border-[#2a4060] text-white ${slim ? 'flex-col justify-center gap-2 py-3' : 'justify-between gap-2'}`}>
            <Link to="/today" aria-label="dentano">{slim ? <BrandMark size={28} /> : <Wordmark />}</Link>
            <button type="button" onClick={toggleSlim} aria-label={t('nav.collapse')} title={t('nav.collapse')}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#afc6df] transition-colors hover:bg-[#234875] hover:text-white">
              {slim
                ? <PanelRightOpen className="h-5 w-5 ltr:-scale-x-100" strokeWidth={1.7} />
                : <PanelRightClose className="h-5 w-5 ltr:-scale-x-100" strokeWidth={1.7} />}
            </button>
          </div>
          {!slim && <div className="mb-1">{clinicCard}</div>}
          {navList(slim)}
          {userBox(slim)}
        </aside>

        {/* Drawer (phone / tablet) */}
        {menuOpen && (
          <div className="tw fixed inset-0 z-50 flex lg:hidden">
            <div className="no-scrollbar flex w-[264px] flex-col overflow-y-auto bg-[#102748] px-3 pb-4 shadow-2xl">
              <div className="mb-3 flex min-h-[64px] items-center justify-between border-b border-[#2a4060] text-white">
                <Wordmark />
                <button type="button" onClick={() => setMenuOpen(false)} className="rounded-md p-1.5 text-[#afc6df] hover:text-white" aria-label={t('common.close')}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mb-1">{clinicCard}</div>
              {navList(false)}
              <div className="mt-3 flex items-center rounded-[9px] bg-[#193658] p-0.5 text-[13px]">
                <button type="button" onClick={() => setLang('en')}
                  className={`flex-1 rounded-lg px-2.5 py-2 font-bold ${lang === 'en' ? 'bg-white text-[#142a3c]' : 'text-[#afc6df]'}`}>EN</button>
                <button type="button" onClick={() => setLang('ar')}
                  className={`flex-1 rounded-lg px-2.5 py-2 font-bold ${lang === 'ar' ? 'bg-white text-[#142a3c]' : 'text-[#afc6df]'}`}>عربي</button>
              </div>
              {userBox(false)}
            </div>
            <div className="flex-1 bg-[#102748]/40" onClick={() => setMenuOpen(false)} />
          </div>
        )}

        {/* Main */}
        <div className="flex min-w-0 flex-1 flex-col pb-[76px] lg:pb-0">
          <header className="tw no-print sticky top-0 z-30 flex h-[74px] items-center gap-3 border-b border-[#dce6ed] bg-white px-4 sm:px-[30px]">
            <Link to="/today" className="text-[#115bab] lg:hidden"><Wordmark size={25} className="text-[21px]" /></Link>
            <button type="button" onClick={openQuickSearch} className="relative hidden w-full max-w-[422px] md:block">
              <Search className="pointer-events-none absolute start-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#566c7d]" strokeWidth={1.9} />
              <span className="flex min-h-[46px] w-full items-center rounded-lg bg-[#f3f7fa] pe-3 ps-11 text-start text-[13.5px] text-[#566c7d] transition-colors hover:bg-[#edf2f6]">
                {t('shell.search')}
              </span>
            </button>
            <div className="flex-1" />
            <button type="button" onClick={openQuickSearch} className="grid h-11 w-11 place-items-center rounded-lg border border-[#dce6ed] bg-white text-[#142a3c] md:hidden" aria-label={t('shell.search')}>
              <Search className="h-[18px] w-[18px]" />
            </button>
            {hasAssistant && (
              <Link to="/assistant" className="hidden min-h-[44px] items-center px-1.5 text-[13px] font-bold text-[#115bab] hover:underline lg:inline-flex">
                {t('shell.assistant')}
              </Link>
            )}
            <button type="button" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="hidden min-h-[44px] items-center px-1.5 text-[13px] font-bold text-[#115bab] hover:underline lg:inline-flex">
              {lang === 'ar' ? 'EN' : 'عربي'}
            </button>
            <button type="button" onClick={() => navigate('/appointments?new=1')}
              className="hidden min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#115bab] px-4 text-[13px] font-bold text-white transition-colors hover:bg-[#0d4a8c] sm:inline-flex">
              <Plus className="h-4 w-4" strokeWidth={2.4} />
              <span>{t('shell.newAppointment')}</span>
            </button>
          </header>

          <main className="content mx-auto w-full max-w-[1400px] flex-1">
            <SubscriptionBanner />
            <Outlet />
          </main>
        </div>
      </div>

      {/* Bottom tabs (phone / tablet) */}
      <nav className="tw no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-[#dce6ed] bg-white pt-2 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
        {bottom.map((item) => {
          const Icon = item.icon
          const active = item.to === current?.to
          return (
            <NavLink key={item.to} to={item.to}
              className={`flex flex-col items-center gap-1 text-[11px] font-bold ${active ? 'text-[#115bab]' : 'text-[#566c7d]'}`}>
              <Icon className="h-[22px] w-[22px]" strokeWidth={1.8} />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
        <button type="button" onClick={() => setMenuOpen(true)}
          className={`flex flex-col items-center gap-1 text-[11px] font-bold ${current && !bottom.some((b) => b.to === current.to) ? 'text-[#115bab]' : 'text-[#566c7d]'}`}>
          <Menu className="h-[22px] w-[22px]" strokeWidth={1.8} />
          <span>{t('nav.more')}</span>
        </button>
      </nav>

      <QuickSearch />
    </div>
  )
}
