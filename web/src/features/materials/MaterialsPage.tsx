import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, MessageSquare, Plus, Search } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { useMember } from '../auth/AuthProvider'
import { useI18n } from '../../i18n'
import { ErrorNote } from '../../components/ErrorNote'
import { Skeleton } from '../../components/Skeleton'
import { templates, waMessage } from '../../lib/whatsapp'
import { getMaterialSummary, getStock, recordCount, type MaterialStock } from './api'
import { CountDialog, HistoryDialog, MaterialForm, PurchaseDialog, RecipeDialog, UsageDialog } from './MaterialDialogs'

type Open = { kind: 'new' } | { kind: 'edit' | 'buy' | 'use' | 'count' | 'history' | 'recipe'; m: MaterialStock } | null

type Chip = 'all' | 'low' | 'inactive'

export function MaterialsPage() {
  const { clinicId, clinicName, role } = useMember()
  const { t, money } = useI18n()
  const qc = useQueryClient()
  const [open, setOpen] = useState<Open>(null)
  const [chip, setChip] = useState<Chip>('all')
  const [search, setSearch] = useState('')
  const [counting, setCounting] = useState<Record<string, string> | null>(null)
  const q = useQuery({ queryKey: ['materials', clinicId], queryFn: () => getStock(clinicId) })
  const summary = useQuery({ queryKey: ['materials-summary', clinicId], queryFn: () => getMaterialSummary(clinicId) })

  const all = q.data ?? []
  const low = all.filter((m) => m.is_low && m.active)
  const inactive = all.filter((m) => !m.active)
  const rows = all
    .filter((m) => chip === 'all' ? m.active : chip === 'low' ? m.is_low && m.active : !m.active)
    .filter((m) => !search.trim() || (m.name ?? '').toLowerCase().includes(search.trim().toLowerCase()))
    // Running out first: the lowest stock against its minimum at the top.
    .sort((a, b) => Number(b.is_low) - Number(a.is_low) || (a.on_hand ?? 0) / Math.max(1, a.min_stock ?? 1) - (b.on_hand ?? 0) / Math.max(1, b.min_stock ?? 1))
  const stockValue = all.filter((m) => m.active).reduce((s, m) => s + Math.max(0, m.on_hand ?? 0) * (m.last_unit_cost ?? 0), 0)
  const daysSince = summary.data?.lastCount
    ? Math.round((Date.now() - new Date(`${summary.data.lastCount}T12:00:00`).getTime()) / 86_400_000) : null

  // Whole-shelf count: type what is actually there, save only what changed.
  const saveCount = useMutation({
    mutationFn: async (values: Record<string, string>) => {
      for (const m of all) {
        const v = values[m.material_id ?? '']
        if (v === undefined || v.trim() === '') continue
        const n = Number(v)
        if (Number.isFinite(n) && n >= 0 && n !== m.on_hand) await recordCount(m.material_id!, n)
      }
    },
    onSuccess: () => {
      setCounting(null)
      for (const k of ['materials', 'materials-summary', 'today']) qc.invalidateQueries({ queryKey: [k] })
    },
  })

  const CARD = 'rounded-[14px] border border-slate-200 bg-white'
  const chipBtn = (on: boolean, danger = false) => `whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-medium ${on ? `bg-white shadow-xs ${danger ? 'text-red-700' : 'text-slate-900'}` : 'text-slate-600'}`

  return (
    <section className="page">
      <div className="tw space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">{t('mat.countN', { n: all.filter((m) => m.active).length })} · {t('mat.buyLogsExpense')}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{t('mat.title')}</h1>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setCounting({})}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <ClipboardCheck className="h-3.5 w-3.5" /><span>{t('mat.fullCount')}</span>
            </button>
            <button type="button" onClick={() => setOpen({ kind: 'new' })}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white shadow-xs hover:bg-teal-800">
              <Plus className="h-3.5 w-3.5" /><span>{t('mat.new')}</span>
            </button>
          </div>
        </div>

        <div className={`grid grid-cols-1 divide-y divide-slate-200/80 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0 rtl:lg:divide-x-reverse ${CARD}`}>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">{t('mat.kpiLow')}</div>
            <div className={`mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums ${low.length > 0 ? 'text-red-600' : 'text-emerald-700'}`}>{low.length}</div>
            <p className="mt-1.5 truncate text-xs text-slate-500">{low.map((m) => m.name).join(' · ') || t('mat.allStocked')}</p>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">{t('mat.kpiValue')}</div>
            <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{money(stockValue)}</div>
            <p className="mt-1.5 text-xs text-slate-500">{t('mat.kpiValueSub')}</p>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">{t('mat.kpiBuys')}</div>
            <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{money(summary.data?.monthBuys ?? 0)}</div>
            <p className="mt-1.5 text-xs text-slate-500">{t('mat.kpiBuysSub', { n: summary.data?.monthBuyCount ?? 0 })}</p>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-slate-500">{t('mat.kpiCount')}</div>
            <div className="mt-2 text-[24px] font-extrabold tracking-[-0.02em] tabular-nums text-slate-900">{daysSince == null ? '—' : daysSince === 0 ? t('today.today') : t('mat.daysAgo', { n: daysSince })}</div>
            <p className="mt-1.5 text-xs text-slate-500">{daysSince == null ? t('mat.neverCounted') : t('mat.countDiff', { n: summary.data?.lastCountDiff ?? 0 })}</p>
          </div>
        </div>

        <div className={`flex flex-wrap items-center justify-between gap-3 p-4 ${CARD}`}>
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('mat.search')} aria-label={t('mat.search')}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-2 pe-3 ps-9 text-xs focus:border-teal-600 focus:bg-white focus:outline-none" />
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button type="button" onClick={() => setChip('all')} className={chipBtn(chip === 'all')}>{t('patients.filter.all')} ({all.length - inactive.length})</button>
            <button type="button" onClick={() => setChip('low')} className={chipBtn(chip === 'low', true)}>{t('mat.chipLow', { n: low.length })}</button>
            {inactive.length > 0 && <button type="button" onClick={() => setChip('inactive')} className={chipBtn(chip === 'inactive')}>{t('mat.chipInactive', { n: inactive.length })}</button>}
          </div>
        </div>

        {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

        <div className={`overflow-hidden ${CARD}`}>
          {q.isPending && <div className="p-5"><Skeleton rows={5} variant="table" /></div>}
          {q.data?.length === 0 && <div className="p-10 text-center text-xs text-slate-500">{t('mat.empty')}</div>}
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
                    <th className="px-5 py-3 text-start font-medium">{t('mat.name')}</th>
                    <th className="px-5 py-3 text-start font-medium">{t('mat.onHand')}</th>
                    <th className="px-5 py-3 text-start font-medium">{t('mat.minStock')}</th>
                    <th className="px-5 py-3 text-end font-medium">{t('mat.lastCostUnit')}</th>
                    <th className="px-5 py-3 text-start font-medium">{t('mat.supplier')}</th>
                    <th className="px-5 py-3 text-end font-medium">{t('patients.col.action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((m) => {
                    const fill = Math.min(100, ((m.on_hand ?? 0) / Math.max(1, (m.min_stock ?? 0) * 2.5)) * 100)
                    return (
                      <tr key={m.material_id} className="group hover:bg-slate-50/70">
                        <td className="px-5 py-3.5">
                          <button type="button" onClick={() => setOpen({ kind: 'history', m })} className="font-semibold text-slate-900 hover:text-teal-700">{m.name}</button>
                          {!m.active && <span className="ms-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{t('mat.inactive')}</span>}
                          <span className="ms-2 inline-flex gap-2 text-[11px] opacity-0 transition-opacity group-hover:opacity-100">
                            <button type="button" className="text-teal-700 hover:underline" onClick={() => setOpen({ kind: 'edit', m })}>{t('mat.editShort')}</button>
                            {role === 'owner' && <button type="button" className="text-teal-700 hover:underline" onClick={() => setOpen({ kind: 'recipe', m })}>{t('mat.recipe')}</button>}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span className={`w-20 font-semibold tabular-nums ${m.is_low ? 'text-red-600' : 'text-slate-900'}`}>{m.on_hand} {m.unit}</span>
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full rounded-full ${m.is_low ? 'bg-red-500' : 'bg-teal-600'}`} style={{ width: `${Math.max(fill, m.on_hand ? 6 : 0)}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 tabular-nums text-slate-500">{m.min_stock} {m.unit}</td>
                        <td className="whitespace-nowrap px-5 py-3.5 text-end tabular-nums text-slate-700">{m.last_unit_cost != null ? money(m.last_unit_cost) : '—'}</td>
                        <td className="px-5 py-3.5 text-slate-600">{m.supplier_name ?? '—'}</td>
                        <td className="px-5 py-3.5 text-end">
                          <div className="inline-flex items-center gap-1.5">
                            {m.is_low && m.supplier_phone && (
                              <a target="_blank" rel="noreferrer"
                                href={waMessage(m.supplier_phone, templates.orderMaterial({ clinic: clinicName, material: m.name ?? '', unit: m.unit ?? '' }))}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#17212b] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-slate-800">
                                <MessageSquare className="h-3 w-3" /><span>{t('mat.orderShort')}</span>
                              </a>
                            )}
                            <button type="button" onClick={() => setOpen({ kind: 'buy', m })}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 hover:border-teal-300 hover:bg-teal-50">{t('mat.buy')}</button>
                            <button type="button" onClick={() => setOpen({ kind: 'use', m })}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50">{t('mat.use')}</button>
                            <button type="button" onClick={() => setOpen({ kind: 'count', m })}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50">{t('mat.count')}</button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {counting && (
        <Modal title={t('mat.fullCount')} onClose={() => setCounting(null)}>
          <form className="dialog-form" onSubmit={(e) => { e.preventDefault(); saveCount.mutate(counting) }}>
            <p className="hint">{t('mat.fullCountHint')}</p>
            <div className="count-grid">
              {all.filter((m) => m.active).map((m) => (
                <label key={m.material_id} className="count-row">
                  <span>{m.name} <span className="muted small">({t('mat.systemSays', { n: m.on_hand ?? 0, unit: m.unit ?? '' })})</span></span>
                  <input type="number" min="0" step="any" dir="ltr" className="inline-number" placeholder={String(m.on_hand ?? 0)}
                    value={counting[m.material_id ?? ''] ?? ''}
                    onChange={(e) => setCounting({ ...counting, [m.material_id ?? '']: e.target.value })} />
                </label>
              ))}
            </div>
            {saveCount.isError && <ErrorNote error={saveCount.error} />}
            <div className="dialog-actions">
              <button type="submit" className="btn btn-primary" disabled={saveCount.isPending}>{saveCount.isPending ? t('common.saving') : t('common.save')}</button>
              <button type="button" className="btn" onClick={() => setCounting(null)}>{t('common.cancel')}</button>
            </div>
          </form>
        </Modal>
      )}

      {open?.kind === 'new' && <MaterialForm onClose={() => setOpen(null)} />}
      {open?.kind === 'edit' && <MaterialForm material={open.m} onClose={() => setOpen(null)} />}
      {open?.kind === 'buy' && <PurchaseDialog material={open.m} onClose={() => setOpen(null)} />}
      {open?.kind === 'use' && <UsageDialog material={open.m} onClose={() => setOpen(null)} />}
      {open?.kind === 'count' && <CountDialog material={open.m} onClose={() => setOpen(null)} />}
      {open?.kind === 'history' && <HistoryDialog material={open.m} onClose={() => setOpen(null)} />}
      {open?.kind === 'recipe' && <RecipeDialog material={open.m} onClose={() => setOpen(null)} />}
    </section>
  )
}
