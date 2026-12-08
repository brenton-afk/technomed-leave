// ─── Lines pasted from a spreadsheet (Brent, 5 Nov 2026) ─────────────────────
// Copying cells out of Excel, Numbers or Google Sheets gives tab-separated
// rows. Columns are read in the order a quote sheet lists them:
//   code · description · quantity · unit price · discount
// A header row ("Item", "Description", …) and blank rows are skipped; a row
// with no quantity and no price is not a line and is skipped too (a total, a
// heading). Nothing is guessed: a price that is not a number stays blank, and
// the line is refused at submit like any other blank price.

const money = v => {
  const s = String(v ?? '').replace(/[$,\s]/g, '')
  if (s === '') return ''
  const n = Number(s)
  return Number.isFinite(n) ? n : ''
}

/** "20.00%" → 20, "0.2" → 20, "20" → 20, "" → 0. */
export function discountOf(v) {
  const s = String(v ?? '').trim()
  if (!s) return 0
  const n = Number(s.replace(/[%\s]/g, ''))
  if (!Number.isFinite(n) || n < 0) return 0
  if (s.includes('%')) return Math.min(n, 100)
  return Math.min(n > 0 && n <= 1 ? n * 100 : n, 100)
}

export function parsePastedLines(text) {
  const out = []
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim()) continue
    const cells = raw.includes('\t') ? raw.split('\t') : raw.split(/\s{2,}|,(?=\S)/)
    const [code = '', description = '', qty = '', price = '', disc = ''] = cells.map(c => c.trim())
    if (/^(item|code)$/i.test(code) && /description/i.test(description)) continue
    const quantity = money(qty)
    const unitPrice = money(price)
    if (quantity === '' && unitPrice === '') continue
    out.push({ code, description, quantity: quantity === '' ? 1 : quantity, unitPrice, discount: discountOf(disc) })
  }
  return out
}

/** One line's amount ex GST, after its discount. */
export const lineAmount = l =>
  (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discount) || 0) / 100)

// ─── Instrument quotes: cost plus a margin, plus freight (Brent, 9 Dec 2026) ─
// "Add a 40% margin to the instruments plus freight and do a quote … a way I
// can do this with the tap of a button." The maker's price (MAC Surgical's
// $595 a chisel) is typed as the cost; the quote carries cost + the margin on
// cost, rounded to the cent, and one freight line. The cost never leaves the
// phone: only the sell price reaches Xero.
export const DEFAULT_MARKUP = 40
export const DEFAULT_FREIGHT = 80
export const FREIGHT_TEXT = 'Freight – Sydney to Hobart'

const round2 = n => Math.round(n * 100) / 100

/** $595 at 40% → $833.00. Blank or nonsense cost → ''. */
export function sellPrice(cost, markup = DEFAULT_MARKUP) {
  const c = Number(String(cost ?? '').replace(/[$,\s]/g, ''))
  if (String(cost ?? '').trim() === '' || !Number.isFinite(c) || c < 0) return ''
  const m = Number(markup)
  return round2(c * (1 + (Number.isFinite(m) ? m : 0) / 100))
}

/** The quote's lines: each at its sell price, then freight if there is any. */
export function instrumentLines(lines = [], { markup = DEFAULT_MARKUP, freight = DEFAULT_FREIGHT, freightText = FREIGHT_TEXT } = {}) {
  const out = lines
    .filter(l => l && (l.code || l.description))
    .map(({ cost, ...l }) => ({ ...l, unitPrice: sellPrice(cost, markup), discount: 0 }))
  const f = Number(freight)
  if (Number.isFinite(f) && f > 0) out.push({ code: '', description: freightText || FREIGHT_TEXT, quantity: 1, unitPrice: round2(f), discount: 0 })
  return out
}

/** Cost, sell and what is made on the instruments (freight left out). */
export function instrumentTotals(lines = [], markup = DEFAULT_MARKUP) {
  let cost = 0, sell = 0
  for (const l of lines) {
    const q = Number(l.quantity) || 0
    const c = Number(l.cost) || 0
    cost += q * c
    sell += q * (Number(sellPrice(l.cost, markup)) || 0)
  }
  return { cost: round2(cost), sell: round2(sell), made: round2(sell - cost) }
}
