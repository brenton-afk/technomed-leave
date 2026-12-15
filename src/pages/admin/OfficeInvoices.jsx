// Office → Invoices, POs and quotes (Brent, 15 Dec 2026): Admin → Invoices on
// a page of its own, for office admins (Toni) who have no Admin section.
// The server checks: every invoice action is requireOfficeAdmin.
import React from 'react'
import { Page, Header, Body } from '../../design/Shell.jsx'
import Invoices from './Invoices.jsx'

export default function OfficeInvoices({ user, onBack }) {
  return (
    <Page>
      <Header eyebrow="Office · Xero" title="Invoices, POs and quotes" onBack={onBack} />
      <Body><Invoices user={user} /></Body>
    </Page>
  )
}
