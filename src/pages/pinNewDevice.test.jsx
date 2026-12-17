import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import PinScreen from './PinScreen.jsx'
import { rememberUser } from '../lastUser.js'

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => false,
  startAuthentication: async () => ({}),
  startRegistration: async () => ({}),
  platformAuthenticatorIsAvailable: async () => false
}))

// Brute-force guard (Brent, 17 Dec 2026): the right PIN on a phone or computer
// not seen before asks for the emailed code once; the device token the server
// gives back is kept and sent with every PIN after.

const EMAIL = 'brenton@technomed.com.au'
const json = body => ({ ok: true, json: async () => body })
let verifies

beforeEach(() => {
  localStorage.clear()
  verifies = []
  global.fetch = vi.fn(async (url, init) => {
    const body = JSON.parse(init.body)
    if (body.action === 'check') return json({ hasPin: true })
    if (body.action === 'passkey-available') return json({ available: false })
    if (body.action === 'verify') {
      verifies.push(body)
      if (!body.code) return json({ valid: false, newDevice: true, needsCode: true, sentTo: 'br•••@technomed.com.au' })
      return json({ valid: true, token: 't', device: 'device-token-from-the-server-0123456789', name: 'Brenton' })
    }
    return json({})
  })
})
afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

const typePin = async pin => {
  for (const d of pin) await act(async () => { fireEvent.keyDown(window, { key: d }) })
}

describe('signing in on a new device', () => {
  it('asks for the emailed code, then keeps the device token', async () => {
    rememberUser(EMAIL)
    const onLogin = vi.fn()
    render(<PinScreen onLogin={onLogin} />)
    await screen.findByText(/4-digit PIN/)
    await typePin('1234')

    const why = await screen.findByText(/first time this phone or computer/)
    expect(why.closest('[data-code-why]').getAttribute('data-code-why')).toBe('device')

    fireEvent.change(document.querySelector('[data-signin-code]'), { target: { value: '482913' } })
    await act(async () => { screen.getByText('Sign in').click() })

    await waitFor(() => expect(onLogin).toHaveBeenCalled())
    expect(verifies[1]).toMatchObject({ pin: '1234', code: '482913' })
    expect(localStorage.getItem(`tm_device:${EMAIL}`)).toBe('device-token-from-the-server-0123456789')
  })

  it('sends the kept token with the next PIN', async () => {
    localStorage.setItem(`tm_device:${EMAIL}`, 'kept-token-0123456789-abcdef')
    rememberUser(EMAIL)
    render(<PinScreen onLogin={() => {}} />)
    await screen.findByText(/4-digit PIN/)
    await typePin('1234')
    await waitFor(() => expect(verifies.length).toBe(1))
    expect(verifies[0].device).toBe('kept-token-0123456789-abcdef')
  })
})
