import { useState } from 'react'
import { Flame, Ghost } from 'lucide-react'
import type { League, Species } from './rank'

export function LeagueBadge({ cap }: { cap: League }) {
  const blue = cap === 1500
  const id = blue ? 'great' : 'ultra'
  const base = blue ? '#2154c5' : '#252833'
  const deep = blue ? '#163381' : '#14151e'
  const stripe = blue ? '#ff4153' : '#ffce21'
  const trim = blue ? '#dfe9ff' : '#ffd32e'
  return (
    <svg className="league-badge" viewBox="0 0 60 66" aria-hidden>
      <defs>
        <linearGradient id={id + '-metal'} x1="0" y1="0" x2=".6" y2="1">
          <stop stopColor={blue ? '#a8c5f0' : '#f8ba28'} />
          <stop offset=".35" stopColor={blue ? '#f7fbff' : '#ffef7c'} />
          <stop offset=".55" stopColor={blue ? '#b2c8f6' : '#ffcf34'} />
          <stop offset="1" stopColor={blue ? '#6880b6' : '#cc8411'} />
        </linearGradient>
        <linearGradient id={id + '-main'} x1="0" x2=".3" y2="1">
          <stop stopColor={blue ? '#428dfa' : '#545765'} />
          <stop offset="1" stopColor={base} />
        </linearGradient>
      </defs>
      <path
        d="M30 2 57 13 55 36Q52 52 30 64 8 52 5 36L3 13Z"
        fill={'url(#' + id + '-metal)'}
        stroke={blue ? '#6784bf' : '#da961b'}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M30 6 53 15 51 35Q49 48 30 60 11 48 9 35L7 15Z"
        fill={'url(#' + id + '-main)'}
        stroke={deep}
        strokeWidth="1.4"
      />
      <path d="M30 7 52 15 50 35Q48 47 30 59Z" fill={deep} opacity=".4" />
      <path d="m10 15 6-2.5 3.5 14-6 2.5zm40 0-6-2.5-3.5 14 6 2.5z" fill={stripe} />
      <path d="m14 37 16 9 16-9q-3 9-16 17-13-8-16-17" fill={deep} />
      <path d="M10 30h40v5H10z" fill={trim} />
      <circle cx="30" cy="32.5" r="13" fill={trim} stroke={deep} strokeWidth="1.3" />
      <path fill={base} d="M17 30h26v5H17z" />
      <circle cx="30" cy="32.5" r="7.4" fill={base} />
      <circle cx="30" cy="32.5" r="4.3" fill={blue ? '#fff' : '#ffdf57'} />
      <path d="M10 17 30 9l20 8" fill="none" stroke="white" strokeOpacity=".5" strokeWidth="1.4" />
    </svg>
  )
}

export function Portrait({ pokemon }: { pokemon: Species }) {
  const [failed, setFailed] = useState<number>()
  const url =
    pokemon.image === 10115
      ? '/marowak.png'
      : 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/' +
        pokemon.image +
        '.png'
  return (
    <img
      className="portrait"
      src={failed === pokemon.image ? '/rankdex.svg' : url}
      alt={pokemon.name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(pokemon.image)}
    />
  )
}

const typeColors: Record<string, string> = {
  fire: '#f87335',
  ghost: '#8064bc',
  grass: '#4c9c46',
  electric: '#cf9208',
  water: '#3686ce',
  normal: '#828592',
  flying: '#748ccc',
  fighting: '#c35241',
  poison: '#a64da6',
  ground: '#aa7546',
  bug: '#849933',
  rock: '#9d864b',
  dragon: '#7362d5',
  steel: '#718c98',
  dark: '#565166',
  psychic: '#d75582',
  fairy: '#d95c9d',
  ice: '#439db7',
}

export function TypeChip({ type }: { type: string }) {
  const Icon = type === 'fire' ? Flame : type === 'ghost' ? Ghost : null
  return (
    <span className="type" style={{ backgroundColor: typeColors[type] }}>
      {Icon && <Icon size={14} className={type} />} {type}
    </span>
  )
}
