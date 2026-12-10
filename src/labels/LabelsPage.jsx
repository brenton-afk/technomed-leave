import React from 'react'
import { Page, Header, Body } from '../design/Shell.jsx'
import LabelStudio from './LabelStudio.jsx'

// Office → Labels (Brent, 10 Dec 2026: "add the labels studio to everyone's
// admin page"). The same Label Studio admins have in Admin; deleting a label
// and Tidy all labels stay with admins (the server says the same).
export default function LabelsPage({ user, onBack }) {
  return (
    <Page>
      <Header eyebrow="Office" title="Labels" onBack={onBack} />
      <Body>
        <LabelStudio user={user} />
      </Body>
    </Page>
  )
}
