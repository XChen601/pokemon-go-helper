import { useState } from 'react'
import { Download } from 'lucide-react'
import { Dialog } from './Dialogs'
import { collectionCsv, collectionReport, summarizeCollection, type ReportRow } from './collectionReport'
import { format } from './rank'

type Scope = 'all' | 'shown' | 'selected'
type Props = {
  all: ReportRow[]
  shown: ReportRow[]
  selected: ReportRow[]
  include: boolean
  close: () => void
}

function download(rows: ReportRow[], extension: 'csv' | 'json') {
  const report = collectionReport(rows)
  const file = extension === 'csv'
    ? new Blob([collectionCsv(report)], { type: 'text/csv;charset=utf-8' })
    : new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'rankdex-collection-' + new Date().toISOString().slice(0, 10) + '.' + extension
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function CollectionReportDialog({ all, shown, selected, include, close }: Props) {
  const filtered = shown.length < all.length
  const [scope, setScope] = useState<Scope>(selected.length ? 'selected' : filtered ? 'shown' : 'all')
  const rows = { all, shown, selected }[scope]
  const stats = summarizeCollection(rows)
  const metrics = [
    { label: 'Overall IV', count: stats.overallAbove95, color: 'var(--red)' },
    { label: 'Great League', count: stats.greatAbove95, color: '#3976db' },
    { label: 'Ultra League', count: stats.ultraAbove95, color: '#7356c9' },
  ]
  return (
    <Dialog title="Stats & export" close={close}>
      <div className="collection-report">
        {filtered || selected.length > 0 ? (
          <select
            aria-label="Pokémon to include"
            value={scope}
            onChange={(e) => setScope(e.target.value as Scope)}
          >
            <option value="all">Entire collection ({format(all.length)})</option>
            {filtered && <option value="shown">Filtered results ({format(shown.length)})</option>}
            {selected.length > 0 && <option value="selected">Selected Pokémon ({format(selected.length)})</option>}
          </select>
        ) : (
          <p>{format(all.length)} saved Pokémon</p>
        )}
        {stats.count ? (
          <>
            <dl className="report-summary">
              <div><dt>Species</dt><dd>{format(stats.species)}</dd></div>
              <div><dt>Average IV</dt><dd>{stats.averageIVPercent}%</dd></div>
              <div><dt>Perfect IVs</dt><dd>{format(stats.perfectIVs)}</dd></div>
            </dl>
            <h3>Pokémon above 95%</h3>
            {metrics.map(({ label, count, color }) => (
              <div className="report-metric" key={label}>
                {label}
                <span aria-hidden="true"><span style={{ width: count / stats.count * 100 + '%', background: color }} /></span>
                <strong>{format(count)}</strong>
              </div>
            ))}
            <p>
              League percentiles {include ? 'include eligible evolutions' : 'use saved forms only'} at a level cap
              of {rows[0].ranks[0].result.max}.
            </p>
            <div className="report-download">
              <h3>Export {format(stats.count)} Pokémon</h3>
              <p>
                Each record includes name, form, type, CP, all three IVs and overall IV %.
                Each league lists the {include ? 'highest-ranked eligible form' : 'saved form'} and its PvPoke rank.
              </p>
              <div className="actions">
                <button type="button" className="button primary" onClick={() => download(rows, 'csv')}>
                  <Download /> Download CSV
                </button>
                <button type="button" className="button secondary" onClick={() => download(rows, 'json')}>
                  <Download /> Download JSON
                </button>
              </div>
            </div>
          </>
        ) : (
          <p>No Pokémon match your filters. Choose the entire collection to see stats and export.</p>
        )}
      </div>
    </Dialog>
  )
}
