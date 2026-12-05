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

  return (
    <section className="page">
      <div className="tw space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-slate-900">{t('mat.title')}</h1>
            <p className="mt-0.5 text-[13px] font-semibold text-slate-500">{t('mat.countN', { n: all.filter((m) => m.active).length })} · {t('mat.buyLogsExpense')}</p>
          </div>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => setCounting({})}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-slate-200 bg-white px-3.5 text-[13.5px] font-bold text-slate-900 hover:bg-slate-50">
              <ClipboardCheck className="h-4 w-4 text-slate-500" /><span>{t('mat.fullCount')}</span>
            </button>
            <button type="button" onClick={() => setOpen({ kind: 'new' })}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-teal-700 px-4 text-[13.5px] font-bold text-white hover:bg-teal-800">
              <Plus className="h-4 w-4" strokeWidth={2.4} /><span>{t('mat.new')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          {([
            [t('mat.kpiTracked'), String(all.length - inactive.length), 'text-slate-900', ''],
            [t('mat.kpiLow'), String(low.length), low.length > 0 ? 'text-[#c0392b]' : 'text-[#13824b]', low.map((m) => m.name).join(' · ')],
            [t('mat.kpiBuys'), money(summary.data?.monthBuys ?? 0), 'text-slate-900', t('mat.kpiBuysSub', { n: summary.data?.monthBuyCount ?? 0 })],
            [t('mat.kpiValue'), money(stockValue), 'text-slate-900', daysSince == null ? t('mat.neverCounted') : `${t('mat.kpiCount')}: ${daysSince === 0 ? t('today.today') : t('mat.daysAgo', { n: daysSince })}`],
          ] as [string, string, string, string][]).map(([l, v, c, sub]) => (
            <div key={l} className={`min-w-0 px-[18px] py-4 ${CARD}`}>
              <p className="text-[13px] font-semibold text-slate-500">{l}</p>
              <p className={`mt-1 text-[22px] font-extrabold leading-tight tracking-[-0.02em] tabular-nums ${c}`}>{v}</p>
              {sub && <p className="mt-1 truncate text-[12px] font-semibold text-slate-400">{sub}</p>}
            </div>
          ))}
        </div>

        {q.isError && <ErrorNote error={q.error} onRetry={() => q.refetch()} />}

        <div className={`overflow-hidden ${CARD}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              {([['all', `${t('patients.filter.all')}`, all.length - inactive.length], ['low', t('mat.kpiLow'), low.length],
                ...(inactive.length > 0 ? [['inactive', t('mat.inactive'), inactive.length]] : [])] as [Chip, string, number][]).map(([k, l, n]) => (
                <button key={k} type="button" onClick={() => setChip(k)}
                  className={`h-[32px] whitespace-nowrap rounded-[9px] border px-3 text-[13px] font-bold ${chip === k ? 'border-teal-200 bg-teal-50 text-teal-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                  {l} <span className="ms-1 font-semibold text-slate-400">{n}</span>
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('mat.search')} aria-label={t('mat.search')}
                className="h-9 w-full rounded-[9px] border border-slate-200 bg-white pe-3 ps-9 text-[13px] font-medium focus:border-teal-600 focus:outline-none" />
            </div>
          </div>
          {q.isPending && <div className="p-5"><Skeleton rows={5} variant="table" /></div>}
          {q.data?.length === 0 && <div className="p-10 text-center text-[13px] font-semibold text-slate-500">{t('mat.empty')}</div>}
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-start">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-[.06em] text-slate-400">
                    <th className="px-4 py-3 text-start font-bold">{t('mat.name')}</th>
                    <th className="px-4 py-3 text-start font-bold">{t('mat.stockMin')}</th>
                    <th className="px-4 py-3 text-start font-bold">{t('mat.supplier')}</th>
                    <th className="px-4 py-3 text-end font-bold">{t('mat.lastCostUnit')}</th>
                    <th className="px-4 py-3 text-end font-bold">{t('mat.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((m) => {
                    const fill = Math.min(100, ((m.on_hand ?? 0) / Math.max(1, (m.min_stock ?? 0) * 2)) * 100)
                    const small = 'h-8 rounded-[9px] border border-slate-200 px-2.5 text-[12px] font-bold text-slate-700 hover:bg-slate-50'
                    return (
                      <tr key={m.material_id} className="text-[13.5px] font-semibold hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <button type="button" onClick={() => setOpen({ kind: 'history', m })} className="text-start font-bold text-slate-900 hover:text-teal-700">{m.name}</button>
                          {!m.active && <span className="ms-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-500">{t('mat.inactive')}</span>}
                          <span className="mt-0.5 flex gap-2.5 text-[12px] font-semibold text-slate-400">
                            <span>{m.unit}</span>
                            <button type="button" className="text-teal-700 hover:underline" onClick={() => setOpen({ kind: 'edit', m })}>{t('mat.editShort')}</button>
                            {role === 'owner' && <button type="button" className="text-teal-700 hover:underline" onClick={() => setOpen({ kind: 'recipe', m })}>{t('mat.recipe')}</button>}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                              <div className={`h-full rounded-full ${m.is_low ? 'bg-[#dc2626]' : 'bg-teal-700'}`} style={{ width: `${Math.max(fill, m.on_hand ? 6 : 0)}%` }} />
                            </div>
                            <span dir="ltr" className={`whitespace-nowrap font-extrabold tabular-nums ${m.is_low ? 'text-[#c0392b]' : 'text-slate-900'}`}>{m.on_hand} / {m.min_stock}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{m.supplier_name ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-end font-extrabold tabular-nums text-slate-900">{m.last_unit_cost != null ? money(m.last_unit_cost) : '—'}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button type="button" onClick={() => setOpen({ kind: 'use', m })} className={small}>{t('mat.use')}</button>
                            <button type="button" onClick={() => setOpen({ kind: 'count', m })} className={small}>{t('mat.count')}</button>
                            <button type="button" onClick={() => setOpen({ kind: 'buy', m })} className={small}>{t('mat.buy')}</button>
                            {m.is_low ? (
                              m.supplier_phone ? (
                                <a target="_blank" rel="noreferrer"
                                  href={waMessage(m.supplier_phone, templates.orderMaterial({ clinic: clinicName, material: m.name ?? '', unit: m.unit ?? '' }))}
                                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-[9px] bg-teal-700 px-3 text-[12.5px] font-bold text-white hover:bg-teal-800">
                                  <MessageSquare className="h-3.5 w-3.5" />{t('mat.reorder')}
                                </a>
                              ) : <span className="rounded-md bg-[#fdeeee] px-2 py-0.5 text-[11.5px] font-bold text-[#c0392b]">{t('mat.lowChip')}</span>
                            ) : <span className="rounded-md bg-[#e6f6ee] px-2 py-0.5 text-[11.5px] font-bold text-[#13824b]">{t('mat.inStock')}</span>}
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
