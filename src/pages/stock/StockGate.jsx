import React, { Suspense } from 'react'
import { ComingSoonSection } from '../Hubs.jsx'
import { Page } from '../../design/Shell.jsx'
import { IconStock } from '../../design/icons.jsx'
import { colour, text, space } from '../../design/tokens.js'
import { useStockAccess } from '../../stock/access.js'

// Kit → Stock on hand for those the draft lets in (src/draftAccess.js, asked of
// the server); the old "Stock take — not set up yet" for everyone else. The
// screens are their own chunk, fetched only when opened.
const StockOnHand = React.lazy(() => import('./StockOnHand.jsx'))

export default function StockGate({ user, onBack }) {
  const ok = useStockAccess(user)
  const soon = (
    <ComingSoonSection eyebrow="Kit and stock" title="Stock take" icon={IconStock} onBack={onBack}
      detail="Counting and reconciling consignment stock will live here. The section exists so the structure is right — tell me how you count today and I'll build it." />
  )
  if (ok === false) return soon
  if (ok === null) return <Page><div style={{ ...text('caption'), color: colour.inkFaint, padding: space.xxxl, textAlign: 'center' }}>Loading…</div></Page>
  return (
    <Suspense fallback={<div style={{ ...text('caption'), color: colour.inkFaint, padding: space.xxxl, textAlign: 'center' }}>Loading…</div>}>
      <StockOnHand user={user} onBack={onBack} fallback={soon} />
    </Suspense>
  )
}
