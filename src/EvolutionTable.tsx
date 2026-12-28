import { ArrowDown, ChevronRight, GitFork } from 'lucide-react'
import { byId, format, formatPercentile, leagueNames, leagues, type Entry, type Result } from './rank'
import { snapshotDate, type Family } from './evolutions'
import { LeagueBadge, Portrait } from './Artwork'

export function EvolutionTable({ family, open }: { family: Family; open: (e: Entry, r: Result) => void }) {
  const { levels, rows } = family
  if (rows.length < 2) return null
  return (
    <section id="evolutions" className="card family">
      <div className="family-title">
        <h2>
          <GitFork size={21} />
          Evolution comparison
        </h2>
        <span>{rows[0].form.ivs.join(' / ')} IVs</span>
      </div>
      <p>
        {levels.length === 1
          ? 'Projected CP uses your Pokémon’s current level of ' + levels[0] + '.'
          : levels.length > 1
            ? 'Several levels match your CP. Check the in-game CP preview before evolving.'
            : 'Enter a matching current CP to check whether an evolution will exceed a league limit.'}{' '}
        Select a percentile to see its stats.
      </p>
      <div className="family-header">
        <div>Pokémon</div>
        {leagues.map((cap) => (
          <div key={cap}>
            <LeagueBadge cap={cap} />
            {leagueNames[cap]}
          </div>
        ))}
      </div>
      {rows.map(({ pokemon, form, results, high, via, gender }, i) => (
        <div key={form.id} className="family-row">
          <div className="family-name">
            <Portrait pokemon={pokemon} />
            <div>
              <h3>{pokemon.name}</h3>
              <span>
                {i === 0 ? 'Current' : via ? 'Via ' + byId.get(via)!.name : 'Evolution'}
                {gender ? ' · ' + gender + ' only' : ''}
              </span>
              {form.cp && (
                <span>
                  CP {format(form.cp)}
                  {high && high !== form.cp ? '–' + format(high) : ''}
                </span>
              )}
            </div>
          </div>
          {results.map((r, j) => {
            const percentile = formatPercentile(r.percentile)
            const uncertain = !r.overCap && high && high > r.cap
            return (
              <button
                key={r.cap}
                className="family-result"
                onClick={() => open(form, r)}
                aria-label={`${pokemon.name} ${leagueNames[r.cap]} details, ${percentile} IV percentile`}
              >
                <span className="mobile-league">{leagueNames[r.cap]}</span>
                <b>
                  {percentile} <ChevronRight size={15} />
                </b>
                {r.overCap || uncertain ? (
                  <span className="blocked">{uncertain ? 'Check CP' : 'Over CP limit'}</span>
                ) : (
                  <span>
                    {format(r.cp)} CP · Lvl {r.level}
                  </span>
                )}
                <span>PvPoke {pokemon.overall[j] ? '#' + format(pokemon.overall[j]) : 'unranked'}</span>
              </button>
            )
          })}
        </div>
      ))}
      <p className="footnote">
        IV percentiles compare spreads within each form. PvPoke ranks standard forms against other Pokémon in open
        leagues as of {snapshotDate}. Some paths require a specific gender, event or evolution condition.
      </p>
      <a href="#root" className="to-top">
        <ArrowDown size={15} /> Back to checker
      </a>
    </section>
  )
}
