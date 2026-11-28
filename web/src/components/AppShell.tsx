import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useAuth, useFeature, useMember } from '../features/auth/AuthProvider'
import { useI18n } from '../i18n'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { ToothMark } from './ToothMark'
import { Icon } from './Icon'
import { QuickSearch } from './QuickSearch'
import { SubscriptionBanner } from './SubscriptionBanner'
import { todayLocal } from '../lib/dates'
import { dayRange } from '../features/appointments/time'

function openQuickSearch() {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
}

export function AppShell() {
  const member = useMember()
  // The clinic's own logo, if one was uploaded in Settings.
  const logo = useQuery({
    queryKey: ['clinic-logo', member.clinicId],
    queryFn: async () =>
      (await supabase.from('clinics').select('logo_url').eq('id', member.clinicId).single()).data?.logo_url ?? null,
    staleTime: 300_000,
  })
  // Small counts beside the menu: what is waiting on each page today.
  const counts = useQuery({
    queryKey: ['nav-counts', member.clinicId],
    queryFn: async () => {
      const today = todayLocal()
      const { from, to } = dayRange(today)
      const head = { count: 'exact' as const, head: true }
      const [appts, labs, low] = await Promise.all([
        supabase.from('appointments').select('id', head).eq('clinic_id', member.clinicId)
          .gte('starts_at', from).lt('starts_at', to).not('status', 'in', '(cancelled,no_show)'),
        supabase.from('lab_case_status').select('id', head).eq('clinic_id', member.clinicId)
          .is('received_on', null).is('cancelled_at', null).lte('expected_on', today),
        supabase.from('material_stock').select('id', head).eq('clinic_id', member.clinicId).eq('is_low', true),
      ])
      return { appts: appts.count ?? 0, labs: labs.count ?? 0, low: low.count ?? 0 }
    },
    staleTime: 60_000,
  })
  const { signOut } = useAuth()
  const { t, lang, setLang } = useI18n()
  const isOwner = member.role === 'owner'
  const hasLabs = useFeature('labs')
  const hasMaterials = useFeature('materials')
  const hasAssistant = useFeature('assistant')
  // The drawer is reception's work too; the money reports are not.
  const canCash = isOwner || member.role === 'receptionist'

  // Phone: the rest of the menu lives in a sheet behind "المزيد".
  const [moreOpen, setMoreOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const onHome = location.pathname === '/today' || location.pathname === '/'
  useEffect(() => { setMoreOpen(false); setUserOpen(false) }, [location.pathname])
  useEffect(() => {
    if (!userOpen) return
    const close = (e: MouseEvent) => { if (!(e.target as Element).closest('.user-menu')) setUserOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setUserOpen(false) }
    document.addEventListener('mousedown', close); window.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc) }
  }, [userOpen])
  useEffect(() => {
    if (!moreOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moreOpen])

  const mark = logo.data ? <img src={logo.data} alt="" className="brand-logo" /> : <ToothMark className="brand-mark" />

  return (
    <div className="shell">
      {/* Phone only: the clinic name goes home, the dots open everything else. */}
      <header className="topbar">
        <Link to="/today" className="brand">
          {mark}
          <span className="brand-name">{member.clinicName || t('appName')}</span>
        </Link>
        <button className="icon-btn" onClick={() => setMoreOpen((v) => !v)} aria-label={t('nav.more')}>
          <Icon name="more" />
        </button>
      </header>

      {/* Desktop: the menu with names, and a count where something is waiting. */}
      <aside className="side" aria-label={t('appName')}>
        <Link to="/today" className="side-brand">
          <span className="side-logo">{logo.data ? <img src={logo.data} alt="" /> : <ToothMark className="side-mark" />}</span>
          <span className="side-name">{member.clinicName || t('appName')}</span>
        </Link>
        <nav className="side-nav">
          <SideLink to="/today" icon="today" label={t('nav.today')} count={counts.data?.appts} />
          <SideLink to="/appointments" icon="calendar" label={t('nav.appointments')} />
          <SideLink to="/patients" icon="patients" label={t('nav.patients')} />
          {hasLabs && <SideLink to="/labs" icon="lab" label={t('nav.labs')} count={counts.data?.labs} alert />}
          {hasMaterials && <SideLink to="/materials" icon="materials" label={t('nav.materials')} count={counts.data?.low} alert />}
          {hasAssistant && <SideLink to="/assistant" icon="assistant" label={t('nav.assistant')} />}
          {(canCash || isOwner) && <span className="side-divider" aria-hidden="true" />}
          {canCash && <SideLink to="/cash" icon="cash" label={t('nav.cash')} />}
          {isOwner && <SideLink to="/finance" icon="finance" label={t('nav.finance')} />}
          {isOwner && <SideLink to="/reports" icon="reports" label={t('nav.reports')} />}
          {isOwner && <SideLink to="/doctors" icon="doctor" label={t('nav.doctors')} />}
          {isOwner && <SideLink to="/settings" icon="settings" label={t('nav.settings')} />}
        </nav>
        {/* Who is signed in, with language and sign out. */}
        <div className="user-menu side-user">
          <button className="side-who" onClick={() => setUserOpen((v) => !v)} aria-expanded={userOpen}>
            <span className="side-avatar" aria-hidden="true">{initials(member.displayName)}</span>
            <span className="side-who-text"><b>{member.displayName}</b><span>{t(`role.${member.role}`)}</span></span>
          </button>
          {userOpen && (
            <div className="user-pop side-pop" role="menu">
              <button role="menuitem" onClick={() => { setUserOpen(false); setLang(lang === 'ar' ? 'en' : 'ar') }}>
                <Icon name="globe" />{t('nav.language')}
              </button>
              <button role="menuitem" onClick={signOut}><Icon name="logout" />{t('nav.signOut')}</button>
            </div>
          )}
        </div>
      </aside>

      <main className="content">
        {/* Desktop top bar on the home page only: search and the two things reception adds all day.
            Every other page starts with its own title; Ctrl K still opens search anywhere. */}
        {onHome && <div className="appbar">
          <button className="appbar-search" onClick={openQuickSearch}>
            <Icon name="search" />
            <span>{t('shell.search')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="appbar-actions">
            <button className="btn" onClick={() => navigate('/patients?new=1')}>{t('shell.newPatient')}</button>
            <button className="btn btn-primary" onClick={() => navigate('/appointments?new=1')}>{t('shell.newAppointment')}</button>
          </div>
        </div>}
        <SubscriptionBanner />
        <Outlet />
      </main>

      {/* Phone only: the four screens reception and the doctor use all day. */}
      <nav className="tabbar">
        <NavLink to="/today" className="tab"><Icon name="today" /><span>{t('nav.today')}</span></NavLink>
        <NavLink to="/appointments" className="tab"><Icon name="calendar" /><span>{t('nav.appointments')}</span></NavLink>
        <NavLink to="/patients" className="tab"><Icon name="patients" /><span>{t('nav.patients')}</span></NavLink>
        <button className={`tab${moreOpen ? ' is-on' : ''}`} onClick={() => setMoreOpen((v) => !v)}>
          <Icon name="more" /><span>{t('nav.more')}</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="sheet-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" />
            <div className="whoami">
              <span className="whoami-name">{member.displayName}</span>
              <span className="whoami-role">{t(`role.${member.role}`)}</span>
            </div>
            <nav className="sheet-nav">
              <button className="nav-link" onClick={() => { setMoreOpen(false); openQuickSearch() }}>
                <Icon name="search" />{t('quick.open')}
              </button>
              {hasAssistant && <NavLink to="/assistant" className="nav-link"><Icon name="assistant" />{t('nav.assistant')}</NavLink>}
              {hasLabs && <NavLink to="/labs" className="nav-link"><Icon name="lab" />{t('nav.labs')}</NavLink>}
              {hasMaterials && <NavLink to="/materials" className="nav-link"><Icon name="materials" />{t('nav.materials')}</NavLink>}
              {isOwner && <NavLink to="/doctors" className="nav-link"><Icon name="doctor" />{t('nav.doctors')}</NavLink>}
              {isOwner && <NavLink to="/finance" className="nav-link"><Icon name="finance" />{t('nav.finance')}</NavLink>}
              {isOwner && <NavLink to="/reports" className="nav-link"><Icon name="reports" />{t('nav.reports')}</NavLink>}
              {canCash && <NavLink to="/cash" className="nav-link"><Icon name="cash" />{t('nav.cash')}</NavLink>}
              {isOwner && <NavLink to="/settings" className="nav-link"><Icon name="settings" />{t('nav.settings')}</NavLink>}
            </nav>
            <div className="sheet-foot">
              <button className="btn" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{t('nav.language')}</button>
              <button className="btn" onClick={signOut}>{t('nav.signOut')}</button>
            </div>
          </div>
        </div>
      )}

      <QuickSearch />
    </div>
  )
}

function SideLink({ to, icon, label, count, alert }: { to: string; icon: string; label: string; count?: number; alert?: boolean }) {
  return (
    <NavLink to={to} className="side-link">
      <Icon name={icon} />
      <span className="side-label">{label}</span>
      {!!count && <span className={`side-count${alert ? ' is-alert' : ''}`}>{count}</span>}
    </NavLink>
  )
}

function initials(name: string) {
  const parts = name.replace(/^(د\.|dr\.?)\s*/i, '').trim().split(/\s+/)
  return (parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')
}
