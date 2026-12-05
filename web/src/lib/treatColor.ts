import type { CSSProperties } from 'react'

// v3 treatment colours: a stripe and a soft background per kind of work.
const PALETTE = {
  exam: ['#3b7dd8', '#eaf2fc'],
  rootCanal: ['#16a34a', '#eaf7ef'],
  crown: ['#dc4c4c', '#fdeeee'],
  cleaning: ['#d48806', '#fdf5e4'],
  consult: ['#7c5cd6', '#f2eefc'],
  implant: ['#0f9488', '#e5f6f4'],
  whitening: ['#5d9c2f', '#eef6e7'],
  followUp: ['#c2772b', '#fbf1e4'],
} as const
type Kind = keyof typeof PALETTE

const RULES: [RegExp, Kind][] = [
  [/عصب|root|canal|endo/i, 'rootCanal'],
  [/طربوش|تاج|كراون|زيركون|crown|bridge|كوبري|veneer|فينير|ماكس/i, 'crown'],
  [/زرع|implant/i, 'implant'],
  [/تنضيف|تنظيف|جير|clean|scal/i, 'cleaning'],
  [/تبييض|whiten|bleach/i, 'whitening'],
  [/استشار|consult/i, 'consult'],
  [/متابع|follow|تقويم|ortho|review/i, 'followUp'],
  [/كشف|حشو|exam|fill/i, 'exam'],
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
