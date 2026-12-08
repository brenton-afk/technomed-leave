import React, { useState } from 'react'
import UsageScan from './UsageScan.jsx'
import ResupplyScan from './ResupplyScan.jsx'
import ScanKindSwitch, { readScanKind } from './scan/ScanKind.jsx'
import { NavGroup, NavCard } from '../design/Shell.jsx'
import { IconFile } from '../design/icons.jsx'

/**
 * The Scan tab: one camera, and a choice of what the paper is (scan/ScanKind.jsx).
 *
 * Always opens on Usage (Brent, 18 Nov 2026: usage forms were being scanned
 * with the resupply scanner, which the phone had remembered from last time).
 * Resupply is chosen each time. And whichever is chosen, the reader says what
 * the paper actually is: the wrong one asks, and "Read it as …" carries the
 * same pages across (`carry`) and reads them there — no second scan.
 */
export default function ScanTab({ user, onNavigate }) {
  const [kind, setKind] = useState(readScanKind)
  const [carry, setCarry] = useState(null)   // { pages, n } — handed to the other scanner
  const choose = next => { setCarry(null); setKind(next) }
  const moveTo = next => pages => { setCarry({ pages, n: Date.now() }); setKind(next) }
  return kind === 'resupply'
    ? <ResupplyScan key={`r${carry?.n || ''}`} user={user} kind={kind} onKind={choose}
        initialPages={carry?.pages} onReadAsUsage={moveTo('usage')} />
    : <UsageScan key={`u${carry?.n || ''}`} user={user} switcher={<ScanKindSwitch kind={kind} onChange={choose} />}
        extra={onNavigate && <ScanFiles onNavigate={onNavigate} />}
        initialPages={carry?.pages} onReadAsResupply={moveTo('resupply')} />
}

/** Patient history and filed usage sheets, under Past scans (moved from Me, Brent 1 Dec 2026). */
function ScanFiles({ onNavigate }) {
  return (
    <div data-scan-files style={{ marginTop: 16 }}>
      <NavGroup label="Files">
        <NavCard icon={IconFile} label="Patient history" tint="sky"
          detail="Every case filed under a surname, whichever surgeon" onClick={() => onNavigate({ tab: 'scan', sub: 'patient' })} />
        <NavCard icon={IconFile} label="Filed usage sheets" tint="ocean"
          detail="Everything saved to Dropbox from a scan" onClick={() => onNavigate({ tab: 'scan', sub: 'usagefiles' })} />
      </NavGroup>
    </div>
  )
}
