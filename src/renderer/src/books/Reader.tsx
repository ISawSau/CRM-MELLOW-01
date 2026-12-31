import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BUNDLED_FONTS,
  FINISHED_FRACTION,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  READER_FONTS,
  READER_FORMATS,
  READER_THEMES,
  bookFormat,
  isDarkReaderTheme,
  lookOf,
  readerFormatOf,
  savedLook,
  type ReaderFormat,
  type BookProgress,
  type ReaderPrefs,
} from '@shared/books'
import { formatNumber } from '@shared/format'
import { t } from '@shared/i18n'
import type { BookMatch, FrameLocation, ReaderTocItem } from '@shared/reader-messages'
import {
  ArrowLeft,
  BookA,
  ChevronLeft,
  ChevronRight,
  Headphones,
  List,
  Pause,
  Play,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import { call } from '../lib/ipc'
import { isMobile } from '../lib/platform'
import { useToast } from '../ui/Toast'
import type { DictLang } from '@shared/dictionary'
import { DictCard } from './DictCard'
import { EbookPane } from './EbookPane'
import { durationLabel, percentLabel } from './format'
import { useBookFile, useReaderPrefs, useReaderUrl, useReadingStats } from './hooks'
import type { PaneEvents, PaneHandle } from './panes'
import { PdfPane } from './PdfPane'
import type { ReaderBook } from './shelf'
import { NO_SEARCH, SearchPanel, type SearchState } from './SearchPanel'
import { Peek } from './peek'
import { ReadingTracker } from './session'
import { Speaker } from './speaker'
import { registerFont } from './fonts'
import { FONT_FAMILIES, frameStyle, luminance, readerColors } from './style'

const THEME_LABELS: Record<ReaderPrefs['theme'], string> = {
  app: 'Como la app',
  papel: 'Papel',
  crema: 'Crema',
  sepia: 'Sepia',
  gris: 'Gris',
  azul: 'Azul noche',
  noche: 'Noche',
  negro: 'Negro',
  propio: 'A tu gusto',
}
const FONT_LABELS: Record<ReaderPrefs['font'], string> = {
  clasica: 'Clásica',
  libro: 'La del libro',
  garamond: 'Garamond',
  literata: 'Literata',
  serif: 'Con remates',
  atkinson: 'Muy legible',
  sans: 'Sin remates',
  dislexia: 'Para dislexia',
}
const FORMAT_LABELS: Record<ReaderFormat, string> = {
  clasico: 'Clásico',
  anterior: 'El de antes',
}
const MARGIN_LABELS = ['Estrechos', 'Normales', 'Anchos', 'Muy anchos']
const WEIGHT_LABELS = ['Normal', 'Más gruesa', 'Negrita']
const SPACING_LABELS = ['Normal', 'Un poco más', 'Más', 'Mucho más']
const ENHANCE_LABELS: Record<ReaderPrefs['pdfEnhance'], string> = {
  no: 'Normal',
  nitido: 'Más nítido',
  contraste: 'Alto contraste',
}
const CROP_LABELS = ['Sin recortar', 'Un poco', 'Más', 'Mucho']

const PARAGRAPH_LABELS: Record<ReaderPrefs['paragraphs'], string> = {
  libro: 'Como el libro',
  sangria: 'Con sangría',
  espacio: 'Con hueco',
}
const INFO_LABELS: Record<ReaderPrefs['info'], string> = {
  nada: 'Nada',
  pagina: 'Página',
  porcentaje: 'Porcentaje',
  capitulo: 'Lo que queda del capítulo',
  libro: 'Lo que queda del libro',
}
const TAP_LABELS: Record<ReaderPrefs['taps'], string> = {
  lados: 'Izquierda atrás, derecha adelante',
  avanza: 'Casi todo avanza (una mano)',
  reves: 'Al revés',
}
const RATES = [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2]
const ICON = { size: 20, strokeWidth: 1.75, 'aria-hidden': true } as const

/** Minutos que se tarda en leer cada «página» si aún no hay ritmo propio. */
const DEFAULT_MIN_PER_PAGE = { pdf: 1.5, ebook: 1.1 }

function TocList({
  items,
  current,
  onGo,
}: {
  items: ReaderTocItem[]
  current: string | null
  onGo: (href: string) => void
}) {
  return (
    <ul className="reader-toc-list">
      {items.map((i, n) => (
        <li key={`${i.href}-${n}`}>
          <button
            type="button"
            className="reader-toc-item"
            aria-current={i.label === current ? 'true' : undefined}
            disabled={!i.href}
            onClick={() => onGo(i.href)}
          >
            {i.label || t('(sin título)')}
          </button>
          {i.subitems?.length ? <TocList items={i.subitems} current={current} onGo={onGo} /> : null}
        </li>
      ))}
    </ul>
  )
}

function Stepper({
  label,
  value,
  onDown,
  onUp,
  testId,
}: {
  label: string
  value: string
  onDown: () => void
  onUp: () => void
  testId: string
}) {
  return (
    <div className="reader-row">
      <span>{label}</span>
      <span className="reader-stepper">
        <button type="button" className="icon-btn" aria-label={t('Menos')} onClick={onDown}>
          −
        </button>
        <span className="num" data-testid={testId}>
          {value}
        </span>
        <button type="button" className="icon-btn" aria-label={t('Más')} onClick={onUp}>
          +
        </button>
      </span>
    </div>
  )
}

/** Lo último que se está guardando: abrir otro libro (o el mismo) espera a que acabe. */
let saving: Promise<unknown> = Promise.resolve()

/**
 * Lector a pantalla completa (D-123), pensado primero para el móvil: toca a los lados para
 * pasar página (o desliza), en el centro para ver u ocultar los controles; en el ordenador,
 * también con las flechas. Guarda por dónde vas y el rato de lectura.
 */
export function Reader({
  book,
  onClose,
  find,
}: {
  book: ReaderBook
  onClose: () => void
  /** Desde «Buscar en todos tus libros» (D-147): ir a este resultado. */
  find?: { query: string; section: number; nth: number } | undefined
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const readerUrl = useReaderUrl()
  const local = useBookFile(book.file.id)
  const stats = useReadingStats()
  const [prefs, setPrefs] = useReaderPrefs()
  const format = bookFormat(book.file.name)
  const [chrome, setChrome] = useState(true)
  const [panel, setPanel] = useState<null | 'toc' | 'ajustes' | 'buscar'>(null)
  const [loc, setLoc] = useState<FrameLocation | null>(null)
  const [toc, setToc] = useState<ReaderTocItem[]>([])
  const [ticks, setTicks] = useState<number[]>([])
  const [error, setError] = useState<string | null>(null)
  const [finishedAsked, setFinishedAsked] = useState(book.state === 'leido')
  const [wide, setWide] = useState(() => window.innerWidth >= 900)
  const pane = useRef<PaneHandle>(null)
  const tracker = useRef<ReadingTracker | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastLoc = useRef<FrameLocation | null>(null)
  const [search, setSearch] = useState<SearchState>(NO_SEARCH)
  const searchId = useRef(0)
  const [note, setNote] = useState<{ text: string; href: string } | null>(null)
  /** De dónde se ha saltado (índice, enlace, búsqueda, barra), para volver (D-137). */
  const [jumps, setJumps] = useState<FrameLocation[]>([])
  const turned = useRef(0)
  /** Modo selección (D-152): tocar una palabra enseña su definición. */
  const [selecting, setSelecting] = useState(false)
  const [word, setWord] = useState<{ word: string; low: boolean } | null>(null)
  const [dictLang, setDictLang] = useState<DictLang>('en')
  const closeWord = useCallback(() => {
    setWord(null)
    // Quita también la marca de la página.
    pane.current?.select(true)
  }, [])
  const setSelection = useCallback((on: boolean) => {
    setSelecting(on)
    setWord(null)
    pane.current?.select(on)
  }, [])
  /**
   * Abierto para mirar un resultado: no se mueve la página por la que ibas hasta que se nota
   * que te has quedado leyendo (unas páginas).
   */
  const peek = useRef(find ? new Peek() : null)
  /** Resultado al que hay que ir en cuanto la búsqueda lo encuentre. */
  const wanted = useRef(find ?? null)
  const [speaking, setSpeaking] = useState<null | 'on' | 'pause'>(null)
  const speaker = useRef<Speaker | null>(null)
  const rate = useRef(prefs.voiceRate)
  // La posición con la que se abrió (no cambia mientras se lee). La da el motor: la de la
  // biblioteca puede ser de antes de la última página si se reabre enseguida (D-137).
  const [start, setStart] = useState<BookProgress | null | undefined>(undefined)

  const saveProgress = useCallback(
    (l: FrameLocation) => {
      if (peek.current !== null) return
      saving = call('books:setProgress', {
        recordId: book.id,
        location: l.cfi,
        fraction: l.fraction,
        page: l.page || null,
        pages: l.pages || null,
        chapter: l.chapter?.slice(0, 300) ?? null,
      })
        .then(() => qc.invalidateQueries({ queryKey: ['books', 'progress'] }))
        .catch(() => {})
    },
    [book.id, qc],
  )

  // Abrir: estado «Leyendo», modo lectura del sistema y el rato de lectura.
  useEffect(() => {
    let closed = false
    void saving
      .then(() =>
        peek.current !== null ? book.progress : call('books:open', { recordId: book.id }),
      )
      .then(
        (p) => !closed && setStart(p),
        () => !closed && setStart(book.progress),
      )
    const tr = new ReadingTracker(book.id)
    tracker.current = tr
    const onResize = () => setWide(window.innerWidth >= 900)
    // Cerrar la app o pasarla a segundo plano guarda ya la página (y el rato de lectura):
    // si no, lo último leído se quedaba sin guardar ni sincronizar (D-126).
    const flush = () => {
      if (saveTimer.current && lastLoc.current) {
        clearTimeout(saveTimer.current)
        saveTimer.current = null
        void saveProgress(lastLoc.current)
      }
      void tr.save()
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      closed = true
      window.removeEventListener('resize', onResize)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHidden)
      if (saveTimer.current) clearTimeout(saveTimer.current)
      if (lastLoc.current) void saveProgress(lastLoc.current)
      void tr.stop().then(() => qc.invalidateQueries({ queryKey: ['books'] }))
      tracker.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `book.progress` solo si falla
  }, [book.id, qc, saveProgress])

  useEffect(() => {
    void call('books:readingMode', { on: true, volumeKeys: prefs.volumeKeys }).catch(() => {})
  }, [prefs.volumeKeys])
  useEffect(
    () => () => void call('books:readingMode', { on: false, volumeKeys: false }).catch(() => {}),
    [],
  )

  const jump = useCallback(() => {
    const l = lastLoc.current
    turned.current = 0
    if (l) setJumps((j) => (j.at(-1)?.cfi === l.cfi ? j : [...j.slice(-9), l]))
  }, [])
  const goBack = () => {
    const l = jumps.at(-1)
    setJumps((j) => j.slice(0, -1))
    if (l) pane.current?.goTo(l.cfi)
  }

  // --- Voz (D-137) ---
  useEffect(() => {
    rate.current = prefs.voiceRate
  }, [prefs.voiceRate])
  useEffect(
    () => () => {
      speaker.current?.stop()
      speaker.current = null
    },
    [],
  )
  const stopSpeaking = useCallback(() => {
    speaker.current?.stop()
    pane.current?.speak('stop')
    setSpeaking(null)
  }, [])
  const speakFrom = (to: 'start' | 'next' | 'prev') => {
    speaker.current ??= new Speaker()
    speaker.current.stop()
    setSpeaking('on')
    pane.current?.speak(to)
  }
  const pauseSpeaking = () => {
    speaker.current?.stop()
    setSpeaking('pause')
  }

  const next = useCallback(() => {
    tracker.current?.touch()
    pane.current?.next()
  }, [])
  const prev = useCallback(() => {
    tracker.current?.touch()
    pane.current?.prev()
  }, [])
  // En el móvil, al pasar página tocando o con el volumen los controles se apartan (como en
  // un lector de ebooks); tocar el centro los vuelve a mostrar. En el ordenador se quedan.
  const turn = useCallback(
    (dir: 1 | -1) => {
      if (isMobile()) setChrome(false)
      setNote(null)
      setWord(null)
      // Unas páginas después de saltar ya no hace falta el botón de volver.
      if (++turned.current > 8) setJumps([])
      if (dir === 1) next()
      else prev()
    },
    [next, prev],
  )

  // Teclado (ordenador), Escape y «atrás» de Android, botones de volumen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (panel) setPanel(null)
        else if (note) setNote(null)
        else if (word) closeWord()
        else if (selecting) setSelection(false)
        else onClose()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setPanel('buscar')
      } else if (!panel && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
        e.preventDefault()
        turn(1)
      } else if (!panel && (e.key === 'ArrowLeft' || e.key === 'PageUp')) {
        e.preventDefault()
        turn(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    const w = window as { __crmVolume?: (key: 'up' | 'down') => boolean }
    w.__crmVolume = (key) => {
      if (!prefs.volumeKeys || panel) return false
      turn(key === 'down' ? 1 : -1)
      return true
    }
    return () => {
      window.removeEventListener('keydown', onKey)
      delete w.__crmVolume
    }
  }, [panel, note, word, selecting, closeWord, setSelection, onClose, turn, prefs.volumeKeys])

  const events: PaneEvents = {
    onOpened: ({ toc: items, sectionFractions, lang }) => {
      if (lang?.toLowerCase().startsWith('es')) setDictLang('es')
      setToc(items)
      setTicks(sectionFractions)
      if (wanted.current) runSearch(wanted.current.query)
    },
    onRelocate: (l) => {
      setLoc(l)
      lastLoc.current = l
      if (peek.current) {
        // Mirar no guarda la página ni cuenta como lectura.
        if (wanted.current || !peek.current.moved(l.cfi)) return
        peek.current = null
        void call('books:open', { recordId: book.id }).catch(() => {})
      }
      tracker.current?.moved(l.fraction)
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null
        void saveProgress(l)
      }, 500)
    },
    onTap: (zone) => {
      tracker.current?.touch()
      if (panel) return setPanel(null)
      if (note) return setNote(null)
      if (zone === 'center') return setChrome((c) => !c)
      const forward =
        prefs.taps === 'avanza' ? true : prefs.taps === 'reves' ? zone === 'left' : zone === 'right'
      turn(forward ? 1 : -1)
    },
    onError: (message) => setError(message),
    onLink: (href) => {
      // Como los enlaces de las notas: el sistema lo abre fuera (solo https).
      if (/^https:\/\//i.test(href)) window.open(href, '_blank', 'noreferrer')
    },
    onEscape: () => {
      if (panel) setPanel(null)
      else if (note) setNote(null)
      else if (word) closeWord()
      else if (selecting) setSelection(false)
      else onClose()
    },
    onWord: (w) => {
      tracker.current?.touch()
      setWord(w.word ? { word: w.word, low: w.low } : null)
    },
    onNoText: () => toast.show(t('Esta página es una imagen: no se pueden elegir sus palabras.')),
    onFind: () => setPanel('buscar'),
    onJump: jump,
    onNote: (n) => {
      tracker.current?.touch()
      setNote(n)
    },
    onFound: (r) => {
      const w = wanted.current
      if (w && r.id === searchId.current) {
        const here = r.items.filter((m) => m.section === w.section)
        // El suyo o, si no se encuentra, el primero de su capítulo.
        const m = here[w.nth] ?? here[0]
        if (m || r.done) wanted.current = null
        if (m) pane.current?.goToMatch(m)
      }
      setSearch((st) =>
        st.id === r.id
          ? { ...st, items: [...st.items, ...r.items], progress: r.progress, done: r.done }
          : st,
      )
    },
    onSpeech: ({ text, lang }) => {
      tracker.current?.touch()
      if (text === null) {
        stopSpeaking()
        toast.show(t('No hay más texto que leer.'))
        return
      }
      void speaker.current
        ?.say(text, lang, () => rate.current)
        .then((r) => {
          if (r === 'done') pane.current?.speak('next')
          else if (r === 'none') {
            stopSpeaking()
            toast.show(
              isMobile()
                ? t('Este móvil no tiene ningún motor de voz. Instala uno y vuelve a probar.')
                : t('Este equipo no tiene voces instaladas.'),
              'error',
            )
          }
        })
    },
  }

  function runSearch(query: string) {
    const id = ++searchId.current
    setSearch({ id, query, items: [], progress: 0, done: !query.trim() })
    pane.current?.search(id, query)
  }
  const goToMatch = (m: BookMatch) => {
    jump()
    pane.current?.goToMatch(m)
    if (window.innerWidth < 900) setPanel(null)
  }

  const style = useMemo(() => frameStyle(prefs, wide), [prefs, wide])
  const colors = readerColors(prefs)
  const dark = isDarkReaderTheme(prefs.theme, colors.dark)

  // Tiempo que queda, con tu ritmo en este libro (o uno de serie hasta tenerlo).
  const remaining = useMemo(() => {
    if (!loc) return null
    const rate = stats.data?.books.find((b) => b.recordId === book.id)?.fractionPerHour
    const perPage = DEFAULT_MIN_PER_PAGE[format] * 60
    const secondsFor = (fraction: number) =>
      rate ? (fraction / rate) * 3600 : loc.pages ? fraction * loc.pages * perPage : null
    const book_ = secondsFor(Math.max(0, 1 - loc.fraction))
    const end = ticks.find((f) => f > loc.fraction + 1e-6) ?? 1
    const chapter = format === 'ebook' ? secondsFor(Math.max(0, end - loc.fraction)) : null
    return { book: book_, chapter }
  }, [loc, stats.data, book.id, format, ticks])

  // Solo si se ha llegado leyendo: saltar al final (buscar, índice) no es terminarlo.
  const finished =
    !!loc && loc.fraction >= FINISHED_FRACTION && !finishedAsked && jumps.length === 0
  const markFinished = async () => {
    setFinishedAsked(true)
    try {
      await call('books:finish', { recordId: book.id })
      toast.show(t('Marcado como leído.'))
    } catch {
      toast.show(t('No se ha podido guardar.'), 'error')
    }
  }

  // De 10 en 10 hasta el 200 %; por encima, de 25 en 25 (llegar al 400 % sin mil toques).
  const sizeStep = (dir: 1 | -1) => {
    const n = prefs.fontSize
    const step = dir > 0 ? (n >= 200 ? 25 : 10) : n > 200 ? 25 : 10
    const next = Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, n + dir * step))
    setPrefs({ fontSize: next })
    return next
  }
  // Los botones A− y A+ de arriba: dicen a qué tamaño se queda.
  const quickSize = (dir: 1 | -1) => {
    tracker.current?.touch()
    toast.show(t('Letra al {n} %', { n: sizeStep(dir) }))
  }
  // Las letras que van con la app, para verlas en sus botones al abrir la apariencia.
  useEffect(() => {
    if (panel !== 'ajustes' || format !== 'ebook') return
    for (const f of BUNDLED_FONTS) void registerFont(f).catch(() => {})
  }, [panel, format])
  const lineStep = (d: number) =>
    setPrefs({
      lineHeight: Math.min(2.4, Math.max(1, Math.round((prefs.lineHeight + d) * 10) / 10)),
    })

  const pageText = loc
    ? format === 'pdf' || (loc.screen && loc.pages)
      ? t('Página {page} de {pages}', { page: loc.page, pages: loc.pages })
      : loc.pages
        ? t('Posición {page} de {pages}', { page: loc.page, pages: loc.pages })
        : ''
    : ''

  // La línea discreta de abajo, con los controles ocultos.
  const infoText = !loc
    ? ''
    : prefs.info === 'pagina'
      ? loc.pages
        ? `${loc.page} / ${loc.pages}`
        : ''
      : prefs.info === 'porcentaje'
        ? percentLabel(loc.fraction)
        : prefs.info === 'capitulo' && remaining?.chapter != null
          ? t('Capítulo: quedan {time}', { time: durationLabel(remaining.chapter) })
          : prefs.info === 'libro' && remaining?.book != null
            ? t('Libro: quedan {time}', { time: durationLabel(remaining.book) })
            : ''
  const back = jumps.at(-1)
  const panelTitle =
    panel === 'toc' ? t('Índice') : panel === 'buscar' ? t('Buscar') : t('Apariencia')
  const mine = savedLook(prefs)
  const isMine =
    !!mine && Object.entries(mine).every(([k, v]) => prefs[k as keyof ReaderPrefs] === v)

  return (
    <div
      className="reader"
      role="dialog"
      aria-modal="true"
      aria-label={book.title}
      data-testid="reader"
      data-theme-dark={dark}
      data-chrome={chrome}
      data-docked={!isMobile() && wide}
      style={{ background: colors.bg, color: colors.fg }}
    >
      <div className="reader-body">
        {error || local.data === false || local.isError ? (
          <div className="reader-error" role="alert">
            <p>{t('No se ha podido abrir el libro.')}</p>
            <p className="faint">
              {error ??
                t('Aún no está en este equipo y no se ha podido bajar. Prueba con conexión.')}
            </p>
            <button type="button" className="btn" onClick={onClose}>
              {t('Volver a la biblioteca')}
            </button>
          </div>
        ) : !local.data || start === undefined ? (
          <div className="reader-error" role="status" data-testid="reader-fetching">
            <p>{t('Bajando el libro…')}</p>
          </div>
        ) : format === 'pdf' ? (
          <PdfPane
            ref={pane}
            file={book.file}
            initialPage={start ? Number(start.location) || null : null}
            mode={prefs.flow}
            invert={dark && prefs.pdfInvert}
            enhance={prefs.pdfEnhance}
            crop={prefs.pdfCrop}
            events={events}
          />
        ) : readerUrl.data ? (
          <EbookPane
            ref={pane}
            readerUrl={readerUrl.data}
            file={book.file}
            location={start?.location ?? null}
            style={style}
            events={events}
          />
        ) : null}
        {prefs.dim > 0 && (
          <div className="reader-dim" style={{ opacity: prefs.dim / 100 }} aria-hidden="true" />
        )}
      </div>

      <header className="reader-top" data-visible={chrome}>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label={t('Cerrar el libro')}
          data-testid="reader-close"
        >
          <ArrowLeft {...ICON} />
        </button>
        <div className="reader-title">
          <strong>{book.title}</strong>
          {loc?.chapter && <span className="faint">{loc.chapter}</span>}
        </div>
        {toc.length > 0 && (
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Índice')}
            data-testid="reader-toc"
            onClick={() => setPanel(panel === 'toc' ? null : 'toc')}
          >
            <List {...ICON} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={t('Buscar en el libro')}
          data-testid="reader-search"
          onClick={() => setPanel(panel === 'buscar' ? null : 'buscar')}
        >
          <Search {...ICON} />
        </button>
        {format === 'ebook' && (
          <span className="reader-size" role="group" aria-label={t('Tamaño de la letra')}>
            <button
              type="button"
              className="icon-btn reader-aa reader-aa-small"
              aria-label={t('Letra más pequeña')}
              data-testid="reader-size-down"
              disabled={prefs.fontSize <= FONT_SIZE_MIN}
              onClick={() => quickSize(-1)}
            >
              A−
            </button>
            <button
              type="button"
              className="icon-btn reader-aa"
              aria-label={t('Letra más grande')}
              data-testid="reader-size-up"
              disabled={prefs.fontSize >= FONT_SIZE_MAX}
              onClick={() => quickSize(1)}
            >
              A+
            </button>
          </span>
        )}
        <button
          type="button"
          className="icon-btn reader-aa"
          aria-label={t('Apariencia')}
          data-testid="reader-settings"
          onClick={() => setPanel(panel === 'ajustes' ? null : 'ajustes')}
        >
          Aa
        </button>
      </header>

      {!chrome && infoText && (
        <div className="reader-info num" data-testid="reader-info" aria-hidden="true">
          {infoText}
        </div>
      )}

      {back && !panel && (
        <div className="reader-back" data-testid="reader-back">
          <button type="button" className="btn" onClick={goBack}>
            <Undo2 size={16} strokeWidth={1.75} aria-hidden="true" />
            {back.pages
              ? t('Volver a la página {page}', { page: back.page })
              : t('Volver a donde estabas')}
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Quedarme aquí')}
            onClick={() => setJumps([])}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      {note && (
        <section
          className="reader-note"
          role="dialog"
          aria-label={t('Nota')}
          data-testid="reader-note"
        >
          <div className="reader-note-text">
            {note.text.split('\n\n').map((x, i) => (
              <p key={i}>{x}</p>
            ))}
          </div>
          <div className="form-actions">
            <button type="button" className="btn" onClick={() => setNote(null)}>
              {t('Cerrar')}
            </button>
            <button
              type="button"
              className="btn-link"
              onClick={() => {
                jump()
                pane.current?.goTo(note.href)
                setNote(null)
              }}
            >
              {t('Ir a la nota')}
            </button>
          </div>
        </section>
      )}

      {selecting && !word && !panel && (
        <div className="reader-back" data-testid="reader-selecting">
          <span className="reader-select-hint">{t('Toca una palabra')}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('Salir del modo selección')}
            onClick={() => setSelection(false)}
          >
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
      {word && (
        <DictCard
          key={`${dictLang}:${word.word}`}
          word={word.word}
          lang={dictLang}
          online={prefs.dictOnline}
          top={word.low}
          onWord={(w) => setWord({ word: w, low: word.low })}
          onLang={setDictLang}
          onClose={closeWord}
        />
      )}

      <footer className="reader-bottom" data-visible={chrome || speaking !== null}>
        {!isMobile() && (
          <button type="button" className="btn" onClick={() => turn(-1)} data-testid="reader-prev">
            {t('Anterior')}
          </button>
        )}
        <div className="reader-progress">
          <div className="reader-line">
            <input
              type="range"
              className="reader-slider"
              min={0}
              max={1000}
              value={Math.round((loc?.fraction ?? 0) * 1000)}
              aria-label={t('Avance del libro')}
              onPointerDown={jump}
              onChange={(e) => {
                tracker.current?.touch()
                pane.current?.goToFraction(Number(e.target.value) / 1000)
              }}
              data-testid="reader-slider"
            />
            <button
              type="button"
              className="icon-btn"
              aria-label={t('Diccionario: elegir palabras')}
              title={t('Diccionario: elegir palabras')}
              aria-pressed={selecting}
              onClick={() => setSelection(!selecting)}
              data-testid="reader-select"
            >
              <BookA {...ICON} />
            </button>
            {speaking === null && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Leer en voz alta')}
                title={t('Leer en voz alta')}
                onClick={() => speakFrom('start')}
                data-testid="reader-speak"
              >
                <Headphones {...ICON} />
              </button>
            )}
          </div>
          <div className="reader-status">
            <span data-testid="reader-page">{pageText}</span>
            {remaining && (
              <span className="faint reader-left" data-testid="reader-left">
                {remaining.chapter !== null && (
                  <span>
                    {t('Capítulo: quedan {time}', { time: durationLabel(remaining.chapter) })}
                  </span>
                )}
                {remaining.book !== null && (
                  <span>{t('Libro: quedan {time}', { time: durationLabel(remaining.book) })}</span>
                )}
              </span>
            )}
            <span className="num" data-testid="reader-percent">
              {loc ? percentLabel(loc.fraction) : ''}
            </span>
          </div>
          {speaking !== null && (
            <div
              className="reader-voice"
              role="group"
              aria-label={t('Voz')}
              data-testid="reader-voice"
            >
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Párrafo anterior')}
                onClick={() => speakFrom('prev')}
              >
                <ChevronLeft {...ICON} />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={speaking === 'on' ? t('Pausar') : t('Seguir')}
                onClick={() => (speaking === 'on' ? pauseSpeaking() : speakFrom('start'))}
              >
                {speaking === 'on' ? <Pause {...ICON} /> : <Play {...ICON} />}
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Párrafo siguiente')}
                onClick={() => speakFrom('next')}
              >
                <ChevronRight {...ICON} />
              </button>
              <select
                className="input"
                value={prefs.voiceRate}
                aria-label={t('Velocidad')}
                onChange={(e) => setPrefs({ voiceRate: Number(e.target.value) })}
              >
                {[...new Set([...RATES, prefs.voiceRate])].map((r) => (
                  <option key={r} value={r}>
                    {formatNumber(r, 2)}×
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Dejar de leer en voz alta')}
                onClick={stopSpeaking}
                data-testid="reader-voice-stop"
              >
                <X {...ICON} />
              </button>
            </div>
          )}
        </div>
        {!isMobile() && (
          <button type="button" className="btn" onClick={() => turn(1)} data-testid="reader-next">
            {t('Siguiente')}
          </button>
        )}
      </footer>

      {finished && (
        <div className="reader-finished" role="status" data-testid="reader-finished">
          <span>{t('¿Lo has terminado?')}</span>
          <button type="button" className="btn btn-primary" onClick={() => void markFinished()}>
            {t('Marcar como leído')}
          </button>
          <button type="button" className="btn btn-link" onClick={() => setFinishedAsked(true)}>
            {t('Todavía no')}
          </button>
        </div>
      )}

      {panel && (
        <>
          <div
            className="reader-scrim"
            data-clear={panel === 'buscar' && wide}
            onClick={() => setPanel(null)}
            aria-hidden="true"
          />
          <section
            className="reader-sheet"
            role="dialog"
            aria-label={panelTitle}
            data-testid={`reader-${panel === 'toc' ? 'toc' : panel === 'buscar' ? 'search' : 'settings'}-panel`}
          >
            <div className="reader-sheet-head">
              <h2>{panelTitle}</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Cerrar')}
                onClick={() => setPanel(null)}
              >
                ×
              </button>
            </div>
            {panel === 'toc' ? (
              <TocList
                items={toc}
                current={loc?.chapter ?? null}
                onGo={(href) => {
                  jump()
                  pane.current?.goTo(href)
                  setPanel(null)
                }}
              />
            ) : panel === 'buscar' ? (
              <SearchPanel
                state={search}
                pdf={format === 'pdf'}
                onSearch={runSearch}
                onGo={goToMatch}
              />
            ) : (
              <div className="reader-settings">
                <div className="reader-row">
                  <span>{t('Formato')}</span>
                  <div className="segmented" role="radiogroup" aria-label={t('Formato')}>
                    {(Object.keys(READER_FORMATS) as ReaderFormat[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        role="radio"
                        aria-checked={readerFormatOf(prefs) === f}
                        data-testid={`reader-format-${f}`}
                        onClick={() => setPrefs(READER_FORMATS[f])}
                      >
                        {t(FORMAT_LABELS[f])}
                      </button>
                    ))}
                    {mine && (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={isMine}
                        data-testid="reader-format-mio"
                        onClick={() => setPrefs(mine)}
                      >
                        {t('El mío')}
                      </button>
                    )}
                  </div>
                </div>
                {!isMine && (
                  <button
                    type="button"
                    className="btn-link reader-save-look"
                    onClick={() => {
                      setPrefs({ mine: lookOf(prefs) })
                      toast.show(t('Guardado como «El mío».'))
                    }}
                    data-testid="reader-save-look"
                  >
                    {mine ? t('Guardar esto como «El mío»') : t('Guardar esto como formato propio')}
                  </button>
                )}
                <div className="reader-themes" role="radiogroup" aria-label={t('Tema')}>
                  {READER_THEMES.map((th) => (
                    <button
                      key={th}
                      type="button"
                      role="radio"
                      aria-checked={prefs.theme === th}
                      className="reader-theme"
                      data-theme={th}
                      data-testid={`reader-theme-${th}`}
                      onClick={() => setPrefs({ theme: th })}
                    >
                      {t(THEME_LABELS[th])}
                    </button>
                  ))}
                </div>
                {prefs.theme === 'propio' && (
                  <div className="reader-row reader-colors">
                    <label>
                      <input
                        type="color"
                        value={prefs.ownBg}
                        onChange={(e) => {
                          const ownBg = e.target.value
                          // Si el texto dejaría de leerse, pasa a claro u oscuro.
                          const bad = Math.abs(luminance(ownBg) - luminance(prefs.ownFg)) < 0.45
                          const ownFg = luminance(ownBg) < 0.5 ? '#d8d2c8' : '#2b2622'
                          setPrefs(bad ? { ownBg, ownFg } : { ownBg })
                        }}
                        data-testid="reader-own-bg"
                      />
                      {t('Fondo')}
                    </label>
                    <label>
                      <input
                        type="color"
                        value={prefs.ownFg}
                        onChange={(e) => setPrefs({ ownFg: e.target.value })}
                        data-testid="reader-own-fg"
                      />
                      {t('Texto')}
                    </label>
                  </div>
                )}
                {format === 'ebook' && (
                  <>
                    <div className="reader-fonts" role="radiogroup" aria-label={t('Tipo de letra')}>
                      {READER_FONTS.map((f) => (
                        <button
                          key={f}
                          type="button"
                          role="radio"
                          aria-checked={prefs.font === f}
                          className="reader-font"
                          data-testid={`reader-font-${f}`}
                          onClick={() => setPrefs({ font: f })}
                        >
                          <span
                            className="reader-font-sample"
                            style={f === 'libro' ? undefined : { fontFamily: FONT_FAMILIES[f] }}
                            aria-hidden="true"
                          >
                            Aa
                          </span>
                          <span>{t(FONT_LABELS[f])}</span>
                        </button>
                      ))}
                    </div>
                    <Stepper
                      label={t('Tamaño')}
                      value={`${prefs.fontSize} %`}
                      onDown={() => sizeStep(-1)}
                      onUp={() => sizeStep(1)}
                      testId="reader-font-size"
                    />
                    <div className="reader-row">
                      <span>{t('Grosor')}</span>
                      <div className="segmented" role="radiogroup" aria-label={t('Grosor')}>
                        {WEIGHT_LABELS.map((l, i) => (
                          <button
                            key={l}
                            type="button"
                            role="radio"
                            aria-checked={prefs.weight === i}
                            data-testid={`reader-weight-${i}`}
                            onClick={() => setPrefs({ weight: i })}
                          >
                            {t(l)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="reader-row">
                      <span>{t('Espaciado')}</span>
                      <select
                        className="input"
                        value={prefs.spacing}
                        onChange={(e) => setPrefs({ spacing: Number(e.target.value) })}
                        aria-label={t('Espaciado')}
                        data-testid="reader-spacing"
                      >
                        {SPACING_LABELS.map((l, i) => (
                          <option key={l} value={i}>
                            {t(l)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Stepper
                      label={t('Interlineado')}
                      value={String(prefs.lineHeight).replace('.', ',')}
                      onDown={() => lineStep(-0.1)}
                      onUp={() => lineStep(0.1)}
                      testId="reader-line-height"
                    />
                    <Stepper
                      label={t('Ancho de la página')}
                      value={String(prefs.width)}
                      onDown={() => setPrefs({ width: Math.max(20, prefs.width - 2) })}
                      onUp={() => setPrefs({ width: Math.min(80, prefs.width + 2) })}
                      testId="reader-width"
                    />
                    <div className="reader-row">
                      <span>{t('Márgenes')}</span>
                      <select
                        className="input"
                        value={prefs.margin}
                        onChange={(e) => setPrefs({ margin: Number(e.target.value) })}
                        aria-label={t('Márgenes')}
                      >
                        {MARGIN_LABELS.map((l, i) => (
                          <option key={l} value={i}>
                            {t(l)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="reader-row">
                      <span>{t('Arriba y abajo')}</span>
                      <select
                        className="input"
                        value={prefs.marginY}
                        onChange={(e) => setPrefs({ marginY: Number(e.target.value) })}
                        aria-label={t('Márgenes de arriba y abajo')}
                      >
                        {MARGIN_LABELS.map((l, i) => (
                          <option key={l} value={i}>
                            {t(l)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="reader-row">
                      <span>{t('Párrafos')}</span>
                      <select
                        className="input"
                        value={prefs.paragraphs}
                        onChange={(e) =>
                          setPrefs({ paragraphs: e.target.value as ReaderPrefs['paragraphs'] })
                        }
                        aria-label={t('Párrafos')}
                        data-testid="reader-paragraphs"
                      >
                        {(['libro', 'sangria', 'espacio'] as const).map((v) => (
                          <option key={v} value={v}>
                            {t(PARAGRAPH_LABELS[v])}
                          </option>
                        ))}
                      </select>
                    </div>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={prefs.hyphens}
                        onChange={(e) => setPrefs({ hyphens: e.target.checked })}
                      />
                      <span>{t('Partir palabras con guiones')}</span>
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={prefs.justify}
                        onChange={(e) => setPrefs({ justify: e.target.checked })}
                      />
                      <span>{t('Texto justificado')}</span>
                    </label>
                  </>
                )}
                <div className="segmented" role="radiogroup" aria-label={t('Pasar página')}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={prefs.flow === 'paginado'}
                    onClick={() => setPrefs({ flow: 'paginado' })}
                    data-testid="reader-flow-paginado"
                  >
                    {t('Página a página')}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={prefs.flow === 'continuo'}
                    onClick={() => setPrefs({ flow: 'continuo' })}
                    data-testid="reader-flow-continuo"
                  >
                    {t('Continuo')}
                  </button>
                </div>
                {format === 'ebook' && wide && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={prefs.spread}
                      onChange={(e) => setPrefs({ spread: e.target.checked })}
                    />
                    <span>{t('Dos páginas si caben')}</span>
                  </label>
                )}
                {format === 'pdf' && (
                  <>
                    <div className="reader-field">
                      <span>{t('Realzar el texto (escaneados antiguos)')}</span>
                      <div
                        className="segmented"
                        role="radiogroup"
                        aria-label={t('Realzar el texto (escaneados antiguos)')}
                      >
                        {(['no', 'nitido', 'contraste'] as const).map((v) => (
                          <button
                            key={v}
                            type="button"
                            role="radio"
                            aria-checked={prefs.pdfEnhance === v}
                            data-testid={`reader-enhance-${v}`}
                            onClick={() => setPrefs({ pdfEnhance: v })}
                          >
                            {t(ENHANCE_LABELS[v])}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="reader-row">
                      <span>{t('Recortar márgenes')}</span>
                      <select
                        className="input"
                        value={prefs.pdfCrop}
                        onChange={(e) => setPrefs({ pdfCrop: Number(e.target.value) })}
                        aria-label={t('Recortar márgenes')}
                        data-testid="reader-crop"
                      >
                        {CROP_LABELS.map((l, i) => (
                          <option key={l} value={i}>
                            {t(l)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={prefs.pdfInvert}
                        onChange={(e) => setPrefs({ pdfInvert: e.target.checked })}
                      />
                      <span>{t('Invertir los colores del PDF con los temas oscuros')}</span>
                    </label>
                  </>
                )}
                <div className="reader-row">
                  <span>{t('Atenuar')}</span>
                  <input
                    type="range"
                    min={0}
                    max={70}
                    step={5}
                    value={prefs.dim}
                    aria-label={t('Atenuar')}
                    onChange={(e) => setPrefs({ dim: Number(e.target.value) })}
                  />
                </div>
                <div className="reader-field">
                  <label htmlFor="reader-info">{t('Con los controles ocultos, enseñar')}</label>
                  <select
                    id="reader-info"
                    className="input"
                    value={prefs.info}
                    onChange={(e) => setPrefs({ info: e.target.value as ReaderPrefs['info'] })}
                    data-testid="reader-info-select"
                  >
                    {(['nada', 'pagina', 'porcentaje', 'capitulo', 'libro'] as const).map((v) => (
                      <option key={v} value={v}>
                        {t(INFO_LABELS[v])}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="reader-field">
                  <label htmlFor="reader-taps">{t('Tocar para pasar página')}</label>
                  <select
                    id="reader-taps"
                    className="input"
                    value={prefs.taps}
                    onChange={(e) => setPrefs({ taps: e.target.value as ReaderPrefs['taps'] })}
                    data-testid="reader-taps"
                  >
                    {(['lados', 'avanza', 'reves'] as const).map((v) => (
                      <option key={v} value={v}>
                        {t(TAP_LABELS[v])}
                      </option>
                    ))}
                  </select>
                </div>
                {format === 'ebook' && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={prefs.animate}
                      onChange={(e) => setPrefs({ animate: e.target.checked })}
                    />
                    <span>{t('Animar el paso de página')}</span>
                  </label>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={prefs.dictOnline}
                    onChange={(e) => setPrefs({ dictOnline: e.target.checked })}
                    data-testid="reader-dict-online"
                  />
                  <span>{t('Diccionario: buscar en internet las palabras que no estén')}</span>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={prefs.resume}
                    onChange={(e) => setPrefs({ resume: e.target.checked })}
                    data-testid="reader-resume"
                  />
                  <span>{t('Al abrir la app, seguir con el libro que estoy leyendo')}</span>
                </label>
                {isMobile() && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={prefs.volumeKeys}
                      onChange={(e) => setPrefs({ volumeKeys: e.target.checked })}
                    />
                    <span>{t('Pasar página con los botones de volumen')}</span>
                  </label>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
