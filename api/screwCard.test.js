// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { readScrewCard } from './_screwCard.js'

describe('reading a screw card', () => {
  it('sends the photo once and cleans what comes back', async () => {
    let sent
    const ask = async ({ request }) => {
      sent = request
      return { content: [{ type: 'text', text: '```json\n{"levels":[{"level":"t1","left":"4.0x30","right":"X"}],"unsure":""}\n```' }] }
    }
    const card = await readScrewCard({ mediaType: 'image/jpeg', data: 'abc' }, { ask })
    expect(sent.messages[0].content[0].source.data).toBe('abc')
    expect(card).toEqual({ levels: [{ level: 'T1', left: '4.0 x 30mm', right: '' }] })
  })

  it('says so when nothing could be read', async () => {
    const ask = async () => ({ content: [{ type: 'text', text: 'sorry' }] })
    const card = await readScrewCard({ mediaType: 'image/jpeg', data: 'abc' }, { ask })
    expect(card.levels).toEqual([])
    expect(card.unsure).toMatch(/could not be read/)
  })
})
