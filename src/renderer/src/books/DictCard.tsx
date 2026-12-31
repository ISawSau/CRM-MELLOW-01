import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { DictEntry, DictLang, OnlineResult } from '@shared/dictionary'
import { t } from '@shared/i18n'
import { call } from '../lib/ipc'
import { searchEnglish } from './dictionary'

type State =
  | { kind: 'busy'; online: boolean }
  | { kind: 'offline'; entries: DictEntry[] }
  | { kind: 'online'; result: OnlineResult }
  | { kind: 'none'; reason: 'none' | 'error' | 'off' }

const posLabel = (pos: string): string => {
  const known: Record<string, string> = {
    noun: t('nombre'),
    verb: t('verbo'),
    adjective: t('adjetivo'),
    adverb: t('adverbio'),
    pronoun: t('pronombre'),
    preposition: t('preposición'),
    conjunction: t('conjunción'),
    determiner: t('determinante'),
    article: t('artículo'),
    interjection: t('interjección'),
    'proper noun': t('nombre propio'),
    name: t('nombre propio'),
  }
  return known[pos.toLowerCase()] ?? pos
}

const SENSES = 3

function Entry({ entry, onWord }: { entry: DictEntry; onWord: (w: string) => void }) {
  const [all, setAll] = useState(false)
  const senses = all ? entry.senses : entry.senses.slice(0, SENSES)
  return (
    <div className="dict-entry" data-testid="dict-entry">
      <p className="dict-head">
        <strong lang="en">{entry.word}</strong> <span className="faint">{posLabel(entry.pos)}</span>
        {entry.ipa && <span className="faint"> {entry.ipa}</span>}
      </p>
      <ol lang="en">
        {senses.map((s, i) => (
          <li key={i}>
            {s.definition}
            {s.example && <span className="dict-example">“{s.example}”</span>}
            {s.synonyms.length > 0 && (
              <span className="dict-synonyms">
                {s.synonyms.map((w) => (
                  <button key={w} type="button" className="btn-link" onClick={() => onWord(w)}>
                    {w}
                  </button>
                ))}
              </span>
            )}
          </li>
        ))}
      </ol>
      {!all && entry.senses.length > SENSES && (
        <button type="button" className="btn-link" onClick={() => setAll(true)}>
          {t('Ver los {n} significados', { n: entry.senses.length })}
        </button>
      )}
    </div>
  )
}

/** Ficha de la palabra tocada (D-152): primero lo que hay en el equipo y, si no, internet. */
export function DictCard({
  word,
  lang,
  online,
  top,
  onWord,
  onLang,
  onClose,
}: {
  word: string
  lang: DictLang
  /** Buscar en internet lo que no esté en el equipo. */
  online: boolean
  /** Arriba, para no tapar una palabra de la mitad de abajo. */
  top: boolean
  onWord: (w: string) => void
  onLang: (l: DictLang) => void
  onClose: () => void
}) {
  const [state, setState] = useState<State>({ kind: 'busy', online: false })
  /** Se ha pedido «Más en internet». */
  const [more, setMore] = useState(false)

  useEffect(() => {
    let live = true
    const show = (s: State) => live && setState(s)
    void (async () => {
      const own = lang === 'en' ? await searchEnglish(word).catch(() => []) : []
      if (own.length && !more) return show({ kind: 'offline', entries: own })
      if (!online && !more) return show({ kind: 'none', reason: 'off' })
      show({ kind: 'busy', online: true })
      const r = await call('dict:online', { word, lang }).catch(() => null)
      if (r?.status === 'ok') show({ kind: 'online', result: r })
      // Falla internet, pero había algo en el equipo: se vuelve a enseñar.
      else if (own.length) show({ kind: 'offline', entries: own })
      else show({ kind: 'none', reason: r?.status === 'none' ? 'none' : 'error' })
    })()
    return () => {
      live = false
    }
  }, [word, lang, online, more])

  const entries =
    state.kind === 'offline' ? state.entries : state.kind === 'online' ? state.result.entries : []
  return (
    <section
      className="reader-note dict-card"
      data-top={top}
      role="dialog"
      aria-label={t('Diccionario')}
      data-testid="dict-card"
    >
      <header className="dict-title">
        <strong data-testid="dict-word">{word}</strong>
        <div className="segmented" role="radiogroup" aria-label={t('Idioma de la palabra')}>
          {(['en', 'es'] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={lang === l}
              onClick={() => onLang(l)}
              data-testid={`dict-lang-${l}`}
            >
              {l === 'en' ? t('Inglés') : t('Español')}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" aria-label={t('Cerrar')} onClick={onClose}>
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </header>
      <div className="reader-note-text" aria-live="polite" data-testid="dict-body">
        {state.kind === 'busy' && (
          <p className="muted">{state.online ? t('Buscando en internet…') : t('Buscando…')}</p>
        )}
        {state.kind === 'none' && (
          <p className="muted">
            {state.reason === 'none'
              ? t('No se ha encontrado.')
              : state.reason === 'off'
                ? t('No está en el diccionario sin conexión.')
                : t('No está en el diccionario sin conexión y no se ha podido buscar en internet.')}
          </p>
        )}
        {state.kind === 'online' && state.result.translations.length > 0 && (
          <p data-testid="dict-translations">
            <span className="faint">{t('En español:')}</span>{' '}
            <strong lang="es">{state.result.translations.join(', ')}</strong>
          </p>
        )}
        {entries.map((e, i) => (
          <Entry key={`${e.word}-${e.pos}-${i}`} entry={e} onWord={onWord} />
        ))}
      </div>
      <footer className="dict-foot">
        {state.kind === 'offline' ? (
          <span className="faint">{t('Sin conexión · Open English WordNet')}</span>
        ) : state.kind === 'online' ? (
          <span className="faint">
            {state.result.url ? (
              <a href={state.result.url} target="_blank" rel="noreferrer noopener">
                Wiktionary
              </a>
            ) : (
              'Wiktionary'
            )}{' '}
            · FreeDictionaryAPI.com
          </span>
        ) : (
          <span />
        )}
        {(state.kind === 'offline' || (state.kind === 'none' && state.reason !== 'none')) && (
          <button
            type="button"
            className="btn-link"
            // Pulsar otra vez tras un fallo lo vuelve a intentar.
            onClick={() => {
              setMore(false)
              setTimeout(() => setMore(true))
            }}
            data-testid="dict-more"
          >
            {lang === 'en' ? t('Más y traducción, en internet') : t('Buscar en internet')}
          </button>
        )}
      </footer>
    </section>
  )
}
