// Office → Brainlab invoice (Brent, 16 Dec 2026: "Toni needs brainlab invoice
// added to her admin hub. Erin does not"). Admin → Brainlab invoice on a page
// of its own, opened from the Admin hub. The server checks: brainlab-* actions
// need mayDoBrainlab (src/officeAccess.js — Brent and Toni).
import React from 'react'
import { Page, Header, Body } from '../../design/Shell.jsx'
import BrainlabInvoice from './BrainlabInvoice.jsx'

export default function OfficeBrainlab({ user, onBack }) {
  return (
    <Page>
      <Header eyebrow="Business operations hub" title="Brainlab invoice" onBack={onBack} />
      <Body><BrainlabInvoice user={user} /></Body>
    </Page>
  )
}
