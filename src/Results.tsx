import {
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  Heart,
  Lightbulb,
  Pencil,
  Shield,
  Sword,
  TriangleAlert,
} from 'lucide-react'
import { byId, format, formatPercentile, ivPercent, leagueNames, type Entry, type Result, type Species } from './rank'
import { snapshotDate, type bestByLeague, type PvPokeRank } from './evolutions'
import { LeagueBadge, Portrait, TypeChip } from './Artwork'

export const stats = [
  { label: 'Attack', Icon: Sword, color: '#f58937' },
  { label: 'Defense', Icon: Shield, color: '#458af7' },
  { label: 'HP', Icon: Heart, color: '#fa5267' },
]

type ProfileProps = { entry: Entry; saved: boolean; edit: () => void; save: () => void }
export function Profile({ entry, saved, edit, save }: ProfileProps) {
  const pokemon = byId.get(entry.id)!
  return (
    <section className="card profile">
      <div className="landscape">
        <span className="dex">#{String(pokemon.dex).padStart(4, '0')}</span>
        <button
          className="round edit"
          title="Edit Pokémon and IVs"
          aria-label="Edit Pokémon and IVs"
          onClick={edit}
        >
          <Pencil size={17} />
        </button>
        <div className="shadow" />
        <Portrait pokemon={pokemon} />
      </div>
      <div className="profile-info">
        <h2>{pokemon.name}</h2>
        <div className="meta">
          {pokemon.types.map((type) => (
            <TypeChip type={type} key={type} />
          ))}
          {entry.cp && (
            <span className="cp">
              CP <strong>{format(entry.cp)}</strong>
            </span>
          )}
          <span className="cp">
            IV <strong>{ivPercent(entry.ivs)}</strong>
          </span>
        </div>
        <div className="stats">
          {stats.map(({ label, Icon, color }, i) => (
            <div key={label} className="stat">
              <div className="stat-label">
                <Icon size={18} color={color} strokeWidth={2.35} />
                {label}
              </div>
              <div className="track">
                <div style={{ background: color, width: (entry.ivs[i] / 15) * 100 + '%' }} />
              </div>
              <div className="stat-value">
                <b>{entry.ivs[i]}</b> / 15
              </div>
            </div>
          ))}
        </div>
        <button className={'button save' + (saved ? ' saved' : '')} onClick={save}>
          {saved ? (
            <>
              <BookmarkCheck />
              Saved to collection
            </>
          ) : (
            <>
              <Bookmark />
              Save to collection
            </>
          )}
        </button>
      </div>
    </section>
  )
}

function Gauge({ result }: { result: Result }) {
  const p = result.percentile
  return (
    <div className="gauge">
      <svg viewBox="0 0 120 120" aria-hidden>
        <circle cx="60" cy="60" r="53" fill="none" stroke="var(--pale)" strokeWidth="10" />
        <circle
          cx="60"
          cy="60"
          r="53"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="10"
          strokeLinecap={p === 0 ? 'butt' : 'round'}
          pathLength="100"
          strokeDasharray={p + ' 100'}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <b>{formatPercentile(p)}</b>
      <span>Percentile</span>
    </div>
  )
}

export function PvPokeRankLabel({
  standing,
  ivFormId,
  overCap,
}: {
  standing: PvPokeRank | undefined
  ivFormId: string
  overCap: boolean
}) {
  if (!standing) return <span>{overCap ? 'PvPoke —' : 'PvPoke unranked'}</span>
  return (
    <>
      <span title={`${standing.pokemon.name} · PvPoke overall on ${snapshotDate}`}>
        PvPoke #{format(standing.rank)}
      </span>
      {standing.pokemon.id !== ivFormId && (
        <span className="best-form" title={standing.pokemon.name}>
          {standing.pokemon.name}
        </span>
      )}
    </>
  )
}

export function LeagueCard({
  pokemon,
  result,
  pvpokeRank,
  open,
}: {
  pokemon: Species
  result: Result
  pvpokeRank: PvPokeRank | undefined
  open: () => void
}) {
  const { cap, rank, cp, level, relative, overCap } = result
  return (
    <section className={'card league ' + (cap === 1500 ? 'great' : 'ultra')}>
      <div className="score">
        <div>
          <div className="league-title">
            <LeagueBadge cap={cap} />
            <div>
              <h2>{leagueNames[cap]}</h2>
              <span>
                <strong>{pokemon.name}</strong> · {format(cap)} CP limit
              </span>
            </div>
          </div>
          <div className="rank" aria-label={'IV rank ' + rank + ' of 4,096'}>
            <b>#{format(rank)}</b>
            <span>/ 4,096</span>
            {overCap ? (
              <span className="over">Over CP limit</span>
            ) : (
              rank <= 40 && <span className="top-rank">{rank === 1 ? 'Rank 1' : 'Top 1%'}</span>
            )}
          </div>
          <p className="league-pvpoke">
            <PvPokeRankLabel standing={pvpokeRank} ivFormId={pokemon.id} overCap={overCap} />
          </p>
        </div>
        <Gauge result={result} />
      </div>
      <div className="league-bottom">
        <div className="metric">
          <span>Target CP</span>
          <b>{format(cp)}</b>
        </div>
        <div className="metric">
          <span>Level</span>
          <b>{level}</b>
        </div>
        <div className="metric">
          <span>Stat product</span>
          <b>{relative.toFixed(2)}%</b>
        </div>
        <button className="details" onClick={open} aria-label={'View ' + leagueNames[cap] + ' details'}>
          Details <ChevronRight size={16} />
        </button>
      </div>
    </section>
  )
}

export function Insight({ ranks, count }: { ranks: ReturnType<typeof bestByLeague>; count: number }) {
  const over = ranks.filter(({ result }) => result.overCap)
  const link = count > 0 && (
    <a href="#evolutions">
      Compare {count} evolution{count === 1 ? '' : 's'} ↓
    </a>
  )
  if (over.length) {
    const { pokemon, form, result } = over[0]
    return (
      <aside className="insight alert">
        <TriangleAlert />
        <p>
          <strong>CP limit exceeded</strong> At {format(form.cp!)} CP, {pokemon.name} is above the limit for{' '}
          {over.length > 1 ? 'both leagues' : leagueNames[result.cap]}. Ranks for lower CP are theoretical. {link}
        </p>
      </aside>
    )
  }
  const aboveTarget = ranks.find(({ form, result }) => form.cp && form.cp > result.cp)
  if (aboveTarget)
    return (
      <aside className="insight alert">
        <TriangleAlert />
        <p>
          <strong>Check the level cap</strong> {aboveTarget.pokemon.name} exceeds the target CP at the selected
          maximum level. Verify the form and CP, or raise the maximum level in settings. {link}
        </p>
      </aside>
    )
  const [great, ultra] = ranks
  const { pokemon, result: best } = great.result.rank <= ultra.result.rank ? great : ultra
  return (
    <aside className="insight">
      <Lightbulb />
      <p>
        <strong>Rank insight</strong>{' '}
        {great.result.rank === ultra.result.rank ? (
          <>Both league results have the same IV rank. Compare the target CP and level before powering up.</>
        ) : (
          <>
            Your best IV rank is for {pokemon.name} in <b>{leagueNames[best.cap]}</b>.
            {best.cp < best.cap * 0.92 ? (
              <>
                {' '}That form reaches only {format(best.cp)} CP at level {best.max}.
              </>
            ) : (
              <>
                {' '}It reaches {format(best.cp)} CP at level {best.level}.
              </>
            )}
          </>
        )}{' '}
        {link || 'No further evolutions listed.'}
      </p>
    </aside>
  )
}
