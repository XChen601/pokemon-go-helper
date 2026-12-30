import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, CloudUpload, Minus, Plus, Search, X } from 'lucide-react'
import {
  byId,
  currentLevel,
  findSpecies,
  format,
  leagueNames,
  type Entry,
  type IVs,
  type MaxLevel,
  type Result,
} from './rank'
import { LeagueBadge } from './Artwork'
import { stats } from './Results'
import { overallCounts, snapshotDate } from './evolutions'

export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-labelledby="dialog-title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-content">
        <header className="dialog-header">
          <h2 id="dialog-title">{title}</h2>
          <button aria-label="Close" className="round" onClick={close}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Editor({
  initial,
  submit,
  review,
  submitText = 'Check IV ranks',
}: {
  initial?: Entry
  submit: (e: Entry) => void
  review: boolean
  submitText?: string
}) {
  const [id, setId] = useState(initial?.id ?? '')
  const [query, setQuery] = useState(byId.get(id)?.name ?? '')
  const [cp, setCP] = useState(initial?.cp?.toString() ?? '')
  const [ivs, setIVs] = useState<IVs>(initial?.ivs ?? [0, 15, 15])
  const [choosing, setChoosing] = useState(false)
  const [cursor, setCursor] = useState(0)
  const matches = findSpecies(query).slice(0, 80)
  const selected = byId.get(id)
  const numericCP = cp ? Number(cp) : undefined
  const entry = { id, cp: numericCP, ivs }
  const select = (key: string) => {
    setId(key)
    setQuery(byId.get(key)!.name)
    setChoosing(false)
  }
  const update = (i: number, v: number) => {
    const next: IVs = [...ivs]
    next[i] = Math.min(15, Math.max(0, Math.round(v)))
    setIVs(next)
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (selected) submit(entry)
      }}
    >
      {review && (
        <p className="notice">We read the bars. Check the Pokémon, form and CP before viewing the ranks.</p>
      )}
      <label htmlFor="species">Pokémon</label>
      <div
        className="choose"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setChoosing(false)
        }}
      >
        <div className="field">
          <Search size={18} />
          <input
            id="species"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={choosing}
            aria-controls="choices"
            aria-activedescendant={choosing && matches[cursor] ? 'option-' + cursor : undefined}
            value={query}
            placeholder="Search by name or Pokédex number"
            autoComplete="off"
            onFocus={(e) => {
              e.target.select()
              setChoosing(true)
              setCursor(0)
            }}
            onClick={() => setChoosing(true)}
            onChange={(e) => {
              const q = e.target.value
              setQuery(q)
              setChoosing(true)
              setCursor(0)
              const first = findSpecies(q)[0]
              setId(first?.name.toLowerCase() === q.toLowerCase() ? first.id : '')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && choosing) {
                e.preventDefault()
                setChoosing(false)
              }
              if (e.key === 'Enter' && choosing) {
                e.preventDefault()
                if (matches[cursor]) select(matches[cursor].id)
              }
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                const next = Math.max(
                  0,
                  Math.min(cursor + (e.key === 'ArrowUp' ? -1 : 1), matches.length - 1),
                )
                setCursor(next)
                setChoosing(true)
                document.getElementById('option-' + next)?.scrollIntoView({ block: 'nearest' })
              }
            }}
          />
          <ChevronDown size={17} />
        </div>
        {choosing && (
          <div role="listbox" id="choices">
            {matches.map((s, i) => (
              <button
                key={s.id}
                id={'option-' + i}
                type="button"
                role="option"
                aria-selected={i === cursor}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(s.id)}
              >
                <span>#{String(s.dex).padStart(4, '0')}</span> {s.name}
              </button>
            ))}
            {!matches.length && <p>No Pokémon found. Try a different name.</p>}
          </div>
        )}
      </div>
      <label htmlFor="current">
        Current CP <span>Optional</span>
      </label>
      <div className="field">
        <input
          id="current"
          placeholder="Enter CP"
          type="number"
          min="10"
          max="9999"
          inputMode="numeric"
          value={cp}
          onChange={(e) => setCP(e.target.value)}
        />
      </div>
      <div className="edit-stats">
        {stats.map(({ Icon, label, color }, i) => (
          <div className="stepper" key={label}>
            <label htmlFor={label}>
              <Icon color={color} size={17} />
              {label}
            </label>
            <input
              type="range"
              id={label}
              value={ivs[i]}
              min={0}
              max={15}
              onChange={(e) => update(i, +e.target.value)}
              style={{ accentColor: color }}
            />
            <div>
              <button
                type="button"
                disabled={!ivs[i]}
                aria-label={'Decrease ' + label}
                onClick={() => update(i, ivs[i] - 1)}
              >
                <Minus size={15} />
              </button>
              <input
                className="iv-number"
                key={ivs[i]}
                type="number"
                inputMode="numeric"
                defaultValue={ivs[i]}
                required
                aria-label={label + ' IV'}
                min="0"
                max="15"
                onBlur={(e) => {
                  update(i, +e.currentTarget.value)
                  e.currentTarget.value = String(
                    Math.min(15, Math.max(0, Math.round(+e.currentTarget.value))),
                  )
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.currentTarget.blur()
                  }
                }}
              />
              <button
                type="button"
                disabled={ivs[i] === 15}
                aria-label={'Increase ' + label}
                onClick={() => update(i, ivs[i] + 1)}
              >
                <Plus size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {numericCP && selected && !currentLevel(selected, entry) ? (
        <p className="notice">
          This CP doesn’t match the species and IVs at any half-level. Double-check the form or leave CP
          blank.
        </p>
      ) : null}
      <button className="button primary wide" disabled={!selected} type="submit">
        {submitText}
      </button>
    </form>
  )
}

export function Details({ r, entry }: { r: Result; entry: Entry }) {
  const best = r.best
  const index = r.cap === 1500 ? 0 : 1
  const overall = byId.get(entry.id)!.overall[index]
  return (
    <>
      <div className="comparison-title">
        <LeagueBadge cap={r.cap} />
        <div>
          <h3>{byId.get(entry.id)!.name}</h3>
          <p>
            {leagueNames[r.cap]} · {format(r.cap)} CP limit · Level {r.max} max
          </p>
        </div>
      </div>
      {r.overCap ? (
        <p className="notice">The current CP is over this league’s limit. This comparison is theoretical.</p>
      ) : entry.cp && entry.cp > r.cp ? (
        <p className="notice">This Pokémon already exceeds the target at the selected maximum level.</p>
      ) : null}
      <table>
        <thead>
          <tr>
            <th>Stat</th>
            <th>Your IVs</th>
            <th>Best IVs</th>
          </tr>
        </thead>
        <tbody>
          {[
            ['Rank', '#' + format(r.rank), '#1'],
            ['Atk / Def / HP', entry.ivs.join(' / '), best.ivs.join(' / ')],
            ['Target CP', format(r.cp), format(best.cp)],
            ['Level', r.level, best.level],
            ['Attack', r.atk.toFixed(2), best.atk.toFixed(2)],
            ['Defense', r.def.toFixed(2), best.def.toFixed(2)],
            ['HP', r.hp, best.hp],
            ['Stat product', format(Math.round(r.product)), format(Math.round(best.product))],
          ].map((row) => (
            <tr key={row[0]}>
              {row.map((col, i) => (
                <td key={i}>{col}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="footnote">
        This spread has {r.relative.toFixed(2)}% of the best stat product.{' '}
        {r.tied > 1 && r.tied + ' spreads share this rank. '}Rank compares all 4,096 IV spreads for this form.
      </p>
      <p className="footnote">
        <a
          href={'https://pvpoke.com/rankings/all/' + r.cap + '/overall/' + entry.id + '/'}
          target="_blank"
          rel="noreferrer"
        >
          PvPoke overall
        </a>{' '}
        · {overall ? '#' + format(overall) + ' of ' + format(overallCounts[index]) : 'Unranked'} in{' '}
        {leagueNames[r.cap]} on {snapshotDate}. This is the species’ standing for its standard form,
        independent of these IVs.
      </p>
    </>
  )
}

export function Help() {
  return (
    <div className="help">
      <h3>
        <CloudUpload size={20} /> Scan an appraisal
      </h3>
      <p>
        In Pokémon GO, open a Pokémon and choose Appraise. When all three bars are visible, take a full
        portrait screenshot. Upload, drop or paste it here.
      </p>
      <p>
        English names work best. Check the form, CP and bars after scanning. Use the pencil to fix a nickname
        or a missed value.
      </p>
        <h3>Scan a video</h3>
        <p>
          Record your phone in portrait while swiping through Appraise. Keep the name, CP and all three
          bars visible. Let the bars settle before each swipe. Choose <b>Upload video</b> or drop the
          recording on IV Checker or Collection.
        </p>
        <p>
          Verified Pokémon save automatically. Keep Live scan open until the video finishes and Processing
          reaches zero. Use Scan history to check or correct uncertain readings. Stop scan or leave this
          page to end playback. Captured appraisals will finish processing.
        </p>
        <h3>Scan a mirrored phone</h3>
      <p>
        On a desktop, choose Live scan and share your AirDroid Cast tab or mirror window. Show the full
        portrait screen. Use Adjust crop to remove borders. Swipe when you see <b>Captured</b>. RankDex looks
        for three stable samples and reads the captured image in the background. A recognized form with a
        matching CP saves automatically. If the queue fills, hold the current appraisal until Captured
        appears.
      </p>
      <p>
        Pause keeps the mirror shared. Stop sharing or leave Live scan to disconnect. Pending scans keep
        processing either way. Before reloading or closing RankDex, wait for Processing to reach zero and
        review uncertain scans. Identical form, CP and IV combinations count as one entry, even for separate
        catches.
      </p>
      <h3>What does the rank mean?</h3>
      <p>
        For each of the 4,096 IV spreads we find the highest half-level under the CP limit, then multiply
        Attack × Defense × whole HP. The largest stat product ranks #1. Equal products share a rank.
      </p>
      <p>
        Percentile shows where this rank falls between last and first. Stat product shows how close your stats
        are to the best spread. IV rank only compares the same species and form. It doesn’t predict wins,
        moves, catch restrictions or cup eligibility.
      </p>
      <h3>Compare evolutions</h3>
      <p>
        Show evolutions is on by default. Each league card shows the best eligible IV rank and PvPoke overall
        rank across the Pokémon and its evolutions. Turn it off to see the current form’s ranks. Scroll below the cards to compare each
        stage with the same IVs. Evolution CP assumes the same level. Target CP includes power-ups. Verify the
        in-game preview for special forms or limited events.
      </p>
      <h3>Where does my data go?</h3>
      <p>
          RankDex checks screenshots, video files and shared frames locally. Small previews for uncertain scans stay in
        memory until resolved or reloaded. Saved entries in this browser contain only the species, CP and IVs.
        Illustrations can load from the PokeAPI sprites repository.
      </p>
      <p className="footnote">
        Data from{' '}
        <a href="https://github.com/pvpoke/pvpoke" target="_blank" rel="noreferrer">
          PvPoke
        </a>{' '}
        and{' '}
        <a href="https://pogoapi.net/documentation/" target="_blank" rel="noreferrer">
          PoGoAPI
        </a>{' '}
        · Artwork via{' '}
        <a href="https://github.com/PokeAPI/sprites" target="_blank" rel="noreferrer">
          PokeAPI
        </a>
        . Unofficial fan tool.
      </p>
    </div>
  )
}

export function Settings({ max, update }: { max: MaxLevel; update: (n: MaxLevel) => void }) {
  return (
    <div className="settings">
      <h3>Maximum Pokémon level</h3>
      <p>Recalculate both leagues and your collection with this level cap.</p>
      {([40, 50, 51] as const).map((level, i) => (
        <label key={level}>
          <input type="radio" name="level" checked={max === level} onChange={() => update(level)} />
          Level {level} <span>{['No XL Candy', 'Standard', 'Best Buddy boost'][i]}</span>
        </label>
      ))}
    </div>
  )
}
