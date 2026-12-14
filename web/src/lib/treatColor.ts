import type { CSSProperties } from 'react'

// v4 treatment colours: a stripe and a soft background per kind of work.
const PALETTE = {
  exam: ['#2375b8', '#eaf4ff'],
  filling: ['#0f8277', '#e3f6f1'],
  rootCanal: ['#7954b3', '#f2ebfc'],
  crown: ['#aa650a', '#fff2d9'],
  cleaning: ['#16809a', '#e4f7fb'],
  implant: ['#b84c59', '#fceaed'],
  whitening: ['#547a25', '#f0f7e6'],
  ortho: ['#4454b2', '#eef0ff'],
  followUp: ['#626d80', '#eef2f5'],
} as const
type Kind = keyof typeof PALETTE

const RULES: [RegExp, Kind][] = [
  [/عصب|root|canal|endo/i, 'rootCanal'],
  [/طربوش|تاج|كراون|زيركون|crown|bridge|كوبري|جسر|veneer|فينير|ماكس/i, 'crown'],
  [/زرع|implant/i, 'implant'],
  [/تنضيف|تنظيف|جير|clean|scal/i, 'cleaning'],
  [/تبييض|whiten|bleach/i, 'whitening'],
  [/تقويم|ortho|brace/i, 'ortho'],
  [/حشو|fill|composite/i, 'filling'],
  [/متابع|follow|review/i, 'followUp'],
  [/كشف|استشار|exam|consult/i, 'exam'],
]

export function treatKind(text: string | null | undefined): Kind {
  const s = text ?? ''
  for (const [re, k] of RULES) if (re.test(s)) return k
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const keys = Object.keys(PALETTE) as Kind[]
  return keys[h % keys.length]
}

/** CSS variables --tc (stripe) and --tb (background) for a piece of work. */
export function treatColor(text: string | null | undefined): CSSProperties {
  const [c, b] = PALETTE[treatKind(text)]
  return { '--tc': c, '--tb': b } as CSSProperties
}

/** The nine kinds of work in legend order, with a sample word that maps to each. */
export const TREAT_LEGEND: { kind: Kind; sample: string }[] = [
  { kind: 'exam', sample: 'كشف' }, { kind: 'filling', sample: 'حشو' }, { kind: 'rootCanal', sample: 'عصب' },
  { kind: 'crown', sample: 'تاج' }, { kind: 'cleaning', sample: 'تنظيف' }, { kind: 'implant', sample: 'زرع' },
  { kind: 'whitening', sample: 'تبييض' }, { kind: 'ortho', sample: 'تقويم' }, { kind: 'followUp', sample: 'متابعة' },
]
