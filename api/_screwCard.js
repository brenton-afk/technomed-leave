// ─── Reading a screw card (Brent, 15 Dec 2026) ───────────────────────────────
// A photo of the card staff fill in as screws go in — a level per row, Left and
// Right, a size or an X in each cell — read into levels for the registrar text.
// The photo is read once and not kept anywhere: not in Redis, not in Dropbox,
// not in a log ("No you don't need to keep the photo"). Rules in
// src/screwCard.js.

import { askClaude } from './_anthropic.js'
import { cleanCard } from '../src/screwCard.js'

const MODEL = process.env.SCREW_CARD_MODEL || process.env.USAGE_VISION_MODEL || 'claude-opus-5'

export const SCREW_CARD_PROMPT = `This is a photo of a handwritten card from a spinal operation. Staff write down each screw as it is put in: one row per vertebral level (for example C3, C4, C7, T1, T12, L4, S1), a Left column and a Right column, and in each cell the screw size as diameter x length in millimetres (for example "3.5 x 16" or "4.0 x 30"). An X, a dash or an empty cell means no screw on that side.

Read every row, top to bottom. Return only JSON, exactly this shape:
{"levels":[{"level":"C3","left":"3.5 x 16","right":"3.5 x 18"}],"unsure":""}

Rules:
- "level" as written, e.g. C3, T1, L5, S1.
- "left" and "right": the size as written, or "" for an X, a dash or nothing.
- Keep a level whose cells are both X (both ""), so the levels skipped are clear.
- Do not guess a size you cannot read: write what you can and say which cell in "unsure". Leave "unsure" empty when everything is clear.
- If the photo is not a screw card, return {"levels":[],"unsure":"Not a screw card"}.`

function parse(text) {
  const s = String(text || '').replace(/```json|```/g, '')
  const a = s.indexOf('{'); const b = s.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try { return JSON.parse(s.slice(a, b + 1)) } catch { return null }
}

/** One page { mediaType, data } → { levels, unsure? }. */
export async function readScrewCard(page, { ask = askClaude } = {}) {
  const message = await ask({
    feature: 'screw-card',
    whenUnavailable: 'The card could not be read right now — type the sizes into the boxes instead.',
    timeoutMs: 60000,
    request: {
      model: MODEL,
      max_tokens: 2000,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: page.mediaType, data: page.data } },
          { type: 'text', text: SCREW_CARD_PROMPT }
        ]
      }]
    }
  })
  const block = (message?.content || []).find(c => c.type === 'text')
  const raw = parse(block?.text)
  if (!raw) return { levels: [], unsure: 'The card could not be read — try a clearer photo, or type the sizes in.' }
  return cleanCard(raw)
}
