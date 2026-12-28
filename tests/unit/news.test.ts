import { globSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { EN } from '@shared/i18n/en'
import {
  classify,
  followsOf,
  groupStories,
  markFor,
  matchedText,
  mentions,
  morningNews,
  type NewsRow,
  NEWS_REASONS,
  placeNews,
  newsTopic,
  readDecision,
  titleDecision,
  type NewsLevel,
} from '@shared/news'
import { Notifier } from '../../src/main/notifier'
import type { Platform } from '../../src/main/platform'
import { NewsService } from '../../src/main/news/news-service'
import { feedDate, parseRss } from '../../src/main/news/rss'
import { VaultService } from '../../src/main/vault/vault-service'
import { TEST_KDF, tempDir } from './helpers'

const vaults: VaultService[] = []
afterEach(() => {
  for (const v of vaults.splice(0)) v.dispose()
})

const item = (title: string, link: string, date: string) =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate></item>`

describe('marcas de las noticias (D-139)', () => {
  const cases: [string, NewsLevel, string | null, boolean?][] = [
    // Lo que pidió el usuario: bajar los tipos, en rojo.
    ['La Fed recorta los tipos de interés en 25 puntos básicos', 'peligro', 'bajan-tipos'],
    ['El BCE bajó los tipos por sorpresa', 'peligro', 'bajan-tipos'],
    ['Nueva bajada de tipos en Suiza', 'peligro', 'bajan-tipos'],
    ['Fed cuts interest rates again', 'peligro', 'bajan-tipos'],
    // Si solo se comenta, todavía no es rojo.
    ['El BCE podría bajar los tipos en marzo', 'atencion', 'bajan-tipos', true],
    ['El oro sube por las expectativas de recorte de tipos', 'atencion', 'bajan-tipos', true],
    ['Illa defenderá el tope a los alquileres', 'atencion', 'precios', true],
    // Y si no los bajan, no se marca.
    ['El BCE descarta bajar los tipos', 'neutral', null],
    ['La Fed mantiene los tipos y no los baja', 'neutral', null],
    // No son tipos de interés.
    ['Bajan los tipos de cambio en Asia', 'neutral', null],
    ['Trump cuts tax rates for companies', 'favorable', 'menos-impuestos'],
    ['Unemployment rate falls, stocks lower', 'neutral', null],
    ['El Banco de Japón compra deuda: nuevas compras de bonos', 'peligro', 'imprimir'],
    ['El Gobierno aprueba un tope al precio del gas', 'peligro', 'precios'],
    ['El Gobierno limita los precios de los alimentos', 'peligro', 'precios'],
    ['Argentina expropia una petrolera', 'peligro', 'propiedad'],
    ['Rescate bancario de 5.000 millones', 'peligro', 'rescates'],
    ['El BCE sube los tipos de interés', 'atencion', 'suben-tipos'],
    ['La inflación sube más de lo esperado', 'atencion', 'inflacion', false],
    ['La inflación baja al 2 %', 'favorable', 'inflacion-baja'],
    ['El déficit público marca un récord', 'atencion', 'deuda'],
    ['El oro marca un nuevo máximo histórico', 'atencion', 'refugio'],
    ['El Ibex cierra plano', 'neutral', null],
  ]
  it.each(cases)('%s → %s', (title, level, reason, maybe) => {
    const v = classify(title)
    expect([v.level, v.reason]).toEqual([level, reason])
    if (maybe !== undefined) expect(v.maybe).toBe(maybe)
  })

  it('las notas oficiales: qué han decidido', () => {
    const fed = (x: string) =>
      `The Committee decided to ${x} the target range for the federal funds rate by 1/4 percentage point`
    expect(readDecision(fed('lower'))).toBe('baja')
    expect(readDecision(fed('raise'))).toBe('sube')
    expect(readDecision('The Committee decided to maintain the target range')).toBe('mantiene')
    expect(
      readDecision('The Governing Council today decided to lower the three key ECB interest rates'),
    ).toBe('baja')
    expect(readDecision('The Committee decided to publish the minutes')).toBeNull()
    expect(titleDecision('Bank Rate maintained at 4% - December 2026')).toBe('mantiene')
    expect(titleDecision('Bank Rate reduced to 3.75%')).toBe('baja')
    expect(classify('Federal Reserve issues FOMC statement', 'baja').level).toBe('peligro')
  })

  it('solo temas de dinero, y de los bancos centrales solo la política monetaria', () => {
    expect(newsTopic('El precio del oro sube')).toBe('metales')
    expect(newsTopic('El Ibex sube un 1 %')).toBe('bolsa')
    expect(newsTopic('Buque de guerra avistado frente a Cuba')).toBeNull()
    // Un peligro no se pierde porque el titular no nombre el tema.
    expect(newsTopic('El Gobierno limita los precios de la luz')).toBe('estado')
    expect(newsTopic('Suiza baja los tipos al 0 %')).toBe('tipos')
    expect(newsTopic('Hotel chain cuts rates for the summer')).toBeNull()
    expect(newsTopic('Goldman ficha a un directivo')).toBeNull()
    expect(newsTopic('Bank of England statement: Persia International Bank Plc', true)).toBeNull()
    expect(newsTopic('Monetary policy decisions', true)).toBe('tipos')
  })

  it('cada motivo tiene su traducción', () => {
    for (const r of Object.values(NEWS_REASONS)) expect(EN[r], r).toBeTruthy()
  })
})

describe('en qué parte va cada noticia (D-142)', () => {
  const cases: [string, string, string | null, string | null][] = [
    ['ara', 'Pimec demana al nou govern un finançament just', 'politica', 'catalunya'],
    ['ara', 'Felip VI activa la investidura de Feijóo', 'politica', 'espana'],
    ['ara', 'Els astronautes tornen a l’Estació Espacial', null, null],
    [
      'expansion',
      'El BOE publica los reales decretos para subir las pensiones',
      'politica',
      'espana',
    ],
    ['expansion', 'Illa defenderá el tope a los alquileres', 'politica', 'catalunya'],
    ['investing', 'Francia adelanta las elecciones presidenciales', 'politica', 'mundo'],
    ['investing', 'UE y Reino Unido, cerca de reducir aranceles sobre el acero', 'politica', 'ue'],
    ['theobjective', 'El juez decreta prisión provisional para el detenido', null, null],
    // El efecto en los mercados y los tipos es economía.
    [
      'investing',
      'El petróleo cae mientras los flujos por Ormuz siguen firmes',
      'economia',
      'materias',
    ],
    ['investing', 'El banco central de Uruguay sube los tipos al 6,25 %', 'economia', 'tipos'],
    [
      'juandemariana',
      '‘Call for papers’ para el XX Congreso de Economía Austríaca',
      'austriaca',
      'charla',
    ],
    ['juandemariana', 'Presentación del libro de Philipp Bagus', 'austriaca', 'charla'],
    ['cobden', 'The Wealth of Nations: A Graphic Novel', 'austriaca', 'libro'],
    ['mises', 'Can America Outgrow Its Debt?', 'austriaca', 'video'],
    ['expansion', 'La escuela austriaca vuelve a las aulas', 'austriaca', 'articulo'],
    ['aier', 'Do Phone Bans Help Schools?', null, null],
  ]
  it.each(cases)('%s: %s', (source, title, section, detail) => {
    const p = placeNews({ source, title, decision: null })
    expect(p && [p.section, p.topic ?? p.scope ?? p.type]).toEqual(section && [section, detail])
  })

  it('marca también la política, en español y catalán', () => {
    expect(classify('El Govern limita els lloguers').reason).toBe('precios')
    expect(classify('Sube el salario mínimo a 1.300 euros').reason).toBe('salario-minimo')
    expect(classify('Salva tots els decrets llei').reason).toBe('decreto')
    expect(classify('Francia adelanta las elecciones')).toMatchObject({
      level: 'neutral',
      reason: 'elecciones',
    })
    expect(classify('La UE firma un acuerdo comercial con India').level).toBe('favorable')
    expect(classify('La inflación ayuda a reducir la deuda').reason).not.toBe('inflacion-baja')
    expect(classify('La oferta de pisos se desploma').level).toBe('neutral')
  })
})

describe('canales RSS', () => {
  it('Atom (YouTube): el enlace va en un atributo', () => {
    const xml = `<feed><entry><title>Human Action</title>
      <link rel="alternate" href="https://www.youtube.com/watch?v=x&amp;t=1"/>
      <published>2026-12-25T08:04:01+00:00</published></entry></feed>`
    expect(parseRss(xml)).toEqual([
      {
        title: 'Human Action',
        url: 'https://www.youtube.com/watch?v=x&t=1',
        publishedAt: '2026-12-25T08:04:01.000Z',
      },
    ])
  })

  it('lee titular, enlace y fecha; lo raro se salta', () => {
    const xml = `<rss><channel><title>Canal</title>
      ${item('<![CDATA[Oro &amp; plata: «sube» <b>hoy</b>]]>', 'https://a.example/1', 'Thu, 24 Dec 2026 08:00:00 +0100')}
      ${item('It&amp;#8217;s gold', 'https://a.example/2', '2026-12-26 16:04:27')}
      ${item('Malo', 'javascript:alert(1)', '2026-12-26 16:04:27')}
      ${item('Sin cifrar', 'http://a.example/3', '2026-12-26 16:04:27')}
      ${item('Sin fecha', 'https://a.example/4', 'ayer')}</channel></rss>`
    expect(parseRss(xml)).toEqual([
      {
        title: 'Oro & plata: «sube» hoy',
        url: 'https://a.example/1',
        publishedAt: '2026-12-24T07:00:00.000Z',
      },
      { title: 'It’s gold', url: 'https://a.example/2', publishedAt: '2026-12-26T16:04:27.000Z' },
    ])
    expect(feedDate('Thu, 17 Dec 2026 12:00:00 Z')).toBe('2026-12-17T12:00:00.000Z')
    expect(parseRss('<html>nada</html>')).toEqual([])
  })
})

describe('servicio de noticias', () => {
  async function setup() {
    const vault = new VaultService({ kdf: TEST_KDF })
    vaults.push(vault)
    await vault.create(tempDir(), 'Boveda', 'contraseña de prueba')
    let now = new Date('2026-12-27T10:00:00Z')
    const urls: string[] = []
    const FED = 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm'
    const news = new NewsService(vault, {
      now: () => now,
      http: (input) => {
        const u = String(input)
        urls.push(u)
        const ok = (b: string) => Promise.resolve(new Response(b))
        if (u.includes('press_monetary'))
          return ok(
            item('Federal Reserve issues FOMC statement', FED, 'Wed, 9 Dec 2026 19:00:00 GMT') +
              item(
                'Federal Reserve issues FOMC statement',
                'https://malo.example/x',
                'Tue, 8 Dec 2026 19:00:00 GMT',
              ),
          )
        if (u === FED)
          return ok('<p>The Committee decided to <b>lower</b> the target range for the rate</p>')
        if (u.includes('news_11') || u.includes('news_25'))
          return ok(
            item(
              'El oro sube',
              `https://es.investing.com/${u.slice(-6, -4)}`,
              '2026-12-26 16:00:00',
            ) +
              item('El oro de hace meses', 'https://es.investing.com/viejo', '2026-06-01 16:00:00'),
          )
        if (u.includes('cobden')) return Promise.reject(new Error('sin red'))
        return ok(u.includes('openlibrary') ? '{"docs":[]}' : '<rss></rss>')
      },
    })
    return { vault, news, urls, setNow: (s: string) => (now = new Date(s)) }
  }

  it('por novedad, con la decisión leída de la nota oficial', async () => {
    const { news, urls, setNow } = await setup()
    await news.refresh()
    const l = news.list()
    expect(l.items.map((i) => [i.title, i.level, i.decision])).toEqual([
      ['El oro sube', 'neutral', null],
      ['Federal Reserve issues FOMC statement', 'peligro', 'baja'],
      ['Federal Reserve issues FOMC statement', 'neutral', null],
    ])
    // Un medio caído no estropea los demás, y se dice cuál.
    expect(l.failed).toEqual(['The Cobden Centre'])
    // La nota solo se abre en la web del propio banco.
    expect(urls.some((u) => u.includes('malo.example'))).toBe(false)
    const n = urls.length
    await news.refresh()
    expect(urls).toHaveLength(n)
    setNow('2026-12-27T10:30:00Z')
    await news.refresh()
    expect(urls.length).toBeGreaterThan(n)
    // La nota ya leída no se vuelve a pedir.
    expect(urls.filter((u) => u.includes('monetary20261209a'))).toHaveLength(1)
  })

  it('un medio apagado ni se pide ni se enseña; las antiguas se borran', async () => {
    const { vault, news, urls, setNow } = await setup()
    await news.refresh()
    news.setSettings({ ...news.settings(), off: ['investing'] })
    expect(news.list().items.every((i) => i.source === 'fed')).toBe(true)
    urls.length = 0
    setNow('2027-03-01T10:00:00Z')
    await news.refresh(true)
    expect(urls.some((u) => u.includes('investing'))).toBe(false)
    expect(vault.sqlite.prepare('SELECT COUNT(*) AS n FROM news_items').get()).toEqual({ n: 0 })
  })
})

// Una sola `\\p{…}` en el motor y la app de Android no arranca: su Node no trae ICU.
it('el motor no usa propiedades Unicode en las expresiones regulares', () => {
  const bad = globSync('src/{main,shared,mobile}/**/*.ts')
    // Solo lo usa la interfaz.
    .filter((f) => !f.endsWith('text-search.ts'))
    .filter((f) =>
      readFileSync(f, 'utf8')
        .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
        .includes('\\p{'),
    )
  expect(bad).toEqual([])
})

describe('avisos de peligro (D-141)', () => {
  async function setup() {
    const vault = new VaultService({ kdf: TEST_KDF })
    vaults.push(vault)
    await vault.create(tempDir(), 'Boveda', 'contraseña de prueba')
    let now = Date.parse('2026-12-27T10:00:00Z')
    const FED = 'https://www.federalreserve.gov/nota.htm'
    const feeds = { investing: '', fed: '', aier: '', page: '' }
    const urls: string[] = []
    const news = new NewsService(vault, {
      now: () => new Date(now),
      http: (input) => {
        const u = String(input)
        urls.push(u)
        return Promise.resolve(
          new Response(
            u === FED
              ? feeds.page
              : u.includes('news_11')
                ? feeds.investing
                : u.includes('press_monetary')
                  ? feeds.fed
                  : u.includes('aier')
                    ? feeds.aier
                    : '',
          ),
        )
      },
    })
    const sent: string[] = []
    const platform = {
      notify: (title: string, body: string) => sent.push(`${title} | ${body}`),
    } as unknown as Platform
    const notifier = new Notifier(vault, platform, undefined, undefined, () => news.watch())
    const ago = (h: number) => new Date(now - h * 3_600_000).toUTCString()
    const press = (title: string, id: string, h: number) =>
      item(title, `https://es.investing.com/${id}`, ago(h))
    return {
      vault,
      news,
      notifier,
      sent,
      urls,
      feeds,
      press,
      fed: (h: number) => item('Federal Reserve issues FOMC statement', FED, ago(h)),
      pass: (h: number) => (now += h * 3_600_000),
    }
  }

  it('avisa una vez de cada peligro nuevo, y de nada más', async () => {
    const s = await setup()
    s.feeds.investing =
      s.press('El oro sube', 'a', 1) +
      s.press('El BCE podría bajar los tipos', 'b', 1) +
      s.press('Rescate bancario de hace días', 'c', 60)
    await s.notifier.checkNews()
    expect(s.sent).toEqual([])
    s.feeds.investing += s.press('El Gobierno limita los precios de la luz', 'd', 0)
    await s.notifier.checkNews()
    await s.notifier.checkNews()
    expect(s.sent).toEqual(['Noticias: peligro | El Gobierno limita los precios de la luz'])
  })

  it('la decisión oficial manda y los medios que la repiten no vuelven a avisar', async () => {
    const s = await setup()
    // La nota aún no se puede leer: no se sabe qué han decidido.
    s.feeds.fed = s.fed(0)
    await s.notifier.checkNews()
    expect(s.sent).toEqual([])
    s.feeds.page = 'The Committee decided to lower the target range for the federal funds rate'
    s.feeds.investing = s.press('La Fed recorta los tipos de interés', 'e', 0)
    await s.notifier.checkNews()
    expect(s.sent).toEqual(['Noticias: peligro | La Reserva Federal baja los tipos de interés'])
    s.pass(2)
    s.feeds.investing += s.press('Wall Street sube tras la bajada de tipos', 'f', 0)
    await s.notifier.checkNews()
    expect(s.sent).toHaveLength(1)
  })

  it('varias a la vez van en un solo aviso', async () => {
    const s = await setup()
    s.feeds.investing =
      s.press('Rescate bancario en Italia', 'g', 1) +
      s.press('Argentina expropia una petrolera de crudo', 'h', 1)
    await s.notifier.checkNews()
    expect(s.sent).toEqual(['Noticias: peligro | Rescate bancario en Italia (y 1 más)'])
  })

  it('en segundo plano no mira los medios de opinión; apagado o bloqueada, nada', async () => {
    const s = await setup()
    await s.notifier.checkNews()
    expect(s.urls.some((u) => u.includes('press_monetary'))).toBe(true)
    expect(s.urls.some((u) => u.includes('aier'))).toBe(false)
    // Y al entrar en la sección se miran todos, sin esperar 20 minutos.
    await s.news.refresh()
    expect(s.urls.some((u) => u.includes('aier'))).toBe(true)
    s.urls.length = 0
    s.vault.data.setNotifySettings({ ...s.vault.data.getNotifySettings(), news: false })
    await s.notifier.checkNews()
    s.vault.data.setNotifySettings({ ...s.vault.data.getNotifySettings(), news: true })
    s.vault.lock()
    await s.notifier.checkNews()
    expect(s.urls).toEqual([])
  })
})

describe('libros y canales sin cambios (D-142)', () => {
  it('libros nuevos de los autores, y un canal que no cambia no se baja dos veces', async () => {
    const vault = new VaultService({ kdf: TEST_KDF })
    vaults.push(vault)
    await vault.create(tempDir(), 'Boveda', 'contraseña de prueba')
    let now = new Date('2026-12-27T10:00:00Z')
    let hits304 = 0
    const doc = (key: string, title: string, author: string) => ({
      key: `/works/${key}`,
      title,
      first_publish_year: 2026,
      author_name: [author],
    })
    const news = new NewsService(vault, {
      now: () => now,
      http: (input, init) => {
        const u = String(input)
        if (u.startsWith('https://openlibrary.org/')) {
          expect(decodeURIComponent(u)).toContain('[2024')
          return Promise.resolve(
            new Response(
              JSON.stringify({
                docs: [
                  doc('OL1W', 'Ensayos', 'Jesús Huerta De Soto'),
                  doc('OL2W', 'Keep Going', 'Ellen Hayek Smith'),
                ],
              }),
            ),
          )
        }
        if (!u.includes('juandemariana')) return Promise.resolve(new Response(''))
        if (new Headers(init?.headers).get('If-None-Match') === '"v1"') {
          hits304++
          return Promise.resolve(new Response(null, { status: 304 }))
        }
        return Promise.resolve(
          new Response(
            item('Argentina, en el sendero', 'https://juandemariana.org/a', now.toUTCString()),
            { headers: { ETag: '"v1"' } },
          ),
        )
      },
    })
    await news.refresh()
    const titles = () => news.list().items.map((i) => [i.title, i.type])
    const all = [
      ['Argentina, en el sendero', 'articulo'],
      ['Ensayos · Jesús Huerta de Soto', 'libro'],
    ]
    expect(titles()).toEqual(all)
    now = new Date('2026-12-27T12:00:00Z')
    await news.refresh()
    expect(hits304).toBe(1)
    // Los libros no caducan a los 60 días.
    expect(titles()).toEqual(all)
    expect(news.list().failed).toEqual([])
  })
})

describe('noticias a tu manera (D-143)', () => {
  const row = (o: Partial<NewsRow>): NewsRow => ({
    id: 'a',
    source: 'ara',
    title: '',
    url: 'https://a.example/',
    publishedAt: '2026-12-27T10:00:00.000Z',
    decision: null,
    section: 'politica',
    topic: null,
    scope: 'espana',
    type: null,
    level: 'neutral',
    reason: null,
    maybe: false,
    mine: false,
    saved: false,
    follows: [],
    others: [],
    ...o,
  })

  it('temas seguidos: todas las palabras, sin plurales ni acentos', () => {
    const f = ['autónomos', 'cuota autónomos', 'Shopify']
    expect(followsOf('El autónomo pagará más', f)).toEqual(['autónomos'])
    expect(followsOf('Sube la cuota de los autónomos', f)).toEqual(['autónomos', 'cuota autónomos'])
    expect(followsOf('Nada que ver', f)).toEqual([])
  })

  it('una marca vale para una noticia o para todas las que digan algo', () => {
    const marks = [
      { id: null, text: 'tope a los alquileres', level: 'neutral' as const },
      { id: 'b', text: null, level: 'favorable' as const },
    ]
    expect(markFor({ id: 'a', title: 'Illa y el TOPE a los alquileres' }, marks)).toBe('neutral')
    expect(markFor({ id: 'b', title: 'El tope a los alquileres' }, marks)).toBe('favorable')
    expect(markFor({ id: 'c', title: 'Otra cosa' }, marks)).toBeNull()
    expect(matchedText('Aprueban un tope a los precios de la luz')).toContain('tope a los precios')
    expect(matchedText('El BCE bajó los tipos')).toContain('los tipos'.slice(0, 3))
  })

  it('junta la misma historia de varios medios y conserva la marca más grave', () => {
    const list = groupStories([
      row({ id: '1', source: 'ara', title: 'El BOE publica els decrets per apujar les pensions' }),
      row({
        id: '2',
        source: 'expansion',
        title: 'La Fed recorta los tipos de interés por sorpresa',
        level: 'neutral',
      }),
      row({
        id: '3',
        source: 'investing',
        title: 'Por sorpresa, la Fed recorta sus tipos de interés',
        level: 'peligro',
        reason: 'bajan-tipos',
      }),
      row({ id: '4', source: 'expansion', title: 'La Fed recorta los tipos de interés otra vez' }),
    ])
    expect(list.map((n) => [n.id, n.others.map((o) => o.id), n.level])).toEqual([
      ['1', [], 'neutral'],
      ['2', ['3'], 'peligro'],
      ['4', [], 'neutral'],
    ])
  })

  it('el resumen de hoy: primero lo rojo, y solo de las últimas 24 horas', () => {
    const now = Date.parse('2026-12-27T12:00:00Z')
    const list = morningNews(
      [
        row({ id: 'n' }),
        row({ id: 'v', level: 'favorable' }),
        row({ id: 'a', level: 'atencion' }),
        row({ id: 'r', level: 'peligro', publishedAt: '2026-12-27T01:00:00.000Z' }),
        row({ id: 'viejo', level: 'peligro', publishedAt: '2026-12-25T01:00:00.000Z' }),
        row({ id: 'sigo', follows: ['vivienda'] }),
        row({ id: 'opinion', level: 'peligro', section: 'austriaca' }),
      ],
      now,
    )
    expect(list.map((n) => n.id)).toEqual(['r', 'a', 'v', 'sigo'])
  })

  it('a quién nombra un titular', () => {
    expect(mentions('Jesús Huerta de Soto', 'Homenaje a Huerta de Soto')).toBe(true)
    expect(mentions('Thomas E. Woods', 'Tiger Woods gana otra vez')).toBe(false)
    expect(mentions('María Blanco Gómez', 'Entrevista a Blanco Gómez')).toBe(true)
  })

  async function setup() {
    const vault = new VaultService({ kdf: TEST_KDF })
    vaults.push(vault)
    await vault.create(tempDir(), 'Boveda', 'contraseña de prueba')
    let now = new Date('2026-12-27T10:00:00Z')
    let feed = ''
    const news = new NewsService(vault, {
      now: () => now,
      http: (input) => {
        const u = String(input)
        return Promise.resolve(
          new Response(
            u.includes('openlibrary')
              ? JSON.stringify({
                  docs: [
                    {
                      key: '/works/OL1W',
                      title: 'Socialismo',
                      first_publish_year: 1992,
                      author_name: ['Jesús Huerta de Soto'],
                    },
                    { key: '/works/OL2W', title: 'Otro', author_name: ['Otra Persona'] },
                  ],
                })
              : u.includes('news_14')
                ? feed
                : '',
          ),
        )
      },
    })
    return {
      vault,
      news,
      setNow: (s: string) => (now = new Date(s)),
      setFeed: (...x: [string, string][]) =>
        (feed = x
          .map(([title, date], i) =>
            item(title, `https://es.investing.com/${title.length}-${i}`, date),
          )
          .join('')),
    }
  }

  it('guardar con nota: no caduca, y se quita', async () => {
    const { news, setNow, setFeed } = await setup()
    setFeed(['La inflación sube al 4 %', '2026-12-26 10:00:00'])
    await news.refresh()
    const id = news.list().items.find((i) => i.source === 'investing')!.id
    news.save(id, 'para el artículo')
    expect(news.list().items.find((i) => i.id === id)?.saved).toBe(true)
    setFeed()
    // 30 días de serie.
    setNow('2027-01-24T10:00:00Z')
    await news.refresh(true)
    expect(news.list().items.some((i) => i.id === id)).toBe(true)
    setNow('2027-01-27T10:00:00Z')
    await news.refresh(true)
    expect(news.list().items.some((i) => i.id === id)).toBe(false)
    expect(news.list().saved).toMatchObject([{ id, note: 'para el artículo', level: 'atencion' }])
    news.save(id, 'otra nota')
    expect(news.list().saved[0]?.note).toBe('otra nota')
    news.unsave(id)
    expect(news.list().saved).toEqual([])
    expect(() => news.save(id, '')).toThrow()
  })

  it('un tema seguido enseña lo que no saldría y conserva su historia', async () => {
    const { news, setNow, setFeed } = await setup()
    news.setSettings({ ...news.settings(), follows: ['Shopify'], keepDays: 7 })
    setFeed(
      ['Shopify estrena una herramienta', '2026-12-26 10:00:00'],
      ['Un titular sin interés', '2026-12-26 10:00:00'],
      ['El oro sube', '2026-12-26 10:00:00'],
    )
    await news.refresh()
    const get = () =>
      news.list().items.flatMap((i) => (i.source === 'investing' ? [[i.title, i.section]] : []))
    expect(get()).toEqual(
      expect.arrayContaining([
        ['Shopify estrena una herramienta', null],
        ['El oro sube', 'economia'],
      ]),
    )
    expect(get()).toHaveLength(2)
    setFeed()
    setNow('2027-03-01T10:00:00Z')
    await news.refresh(true)
    expect(get()).toEqual([['Shopify estrena una herramienta', null]])
  })

  it('una marca quitada tampoco avisa', async () => {
    const { news, setFeed } = await setup()
    news.setSettings({
      ...news.settings(),
      marks: [{ id: null, text: 'rescate bancario', level: 'neutral' }],
    })
    setFeed(['Rescate bancario en Italia', '2026-12-27 09:00:00'])
    expect(await news.watch()).toEqual([])
    expect(news.list().items[0]).toMatchObject({ level: 'neutral', mine: true })
  })

  it('una charla va a Tareas y avisa el día antes', async () => {
    const { vault, news, setFeed } = await setup()
    setFeed(['La escuela austriaca, a debate en Barcelona', '2026-12-26 10:00:00'])
    await news.refresh()
    const n = news.list().items.find((i) => i.type === 'charla')!
    const id = news.addTalk(n.id, 'Debate en Barcelona', '2027-01-15')
    expect(vault.data.get(id).title).toBe('Debate en Barcelona')
    expect(news.talksOn('2027-01-15')).toBe(1)
    expect(news.talksOn('2027-01-16')).toBe(0)
    const sent: string[] = []
    const platform = { notify: (_: string, b: string) => sent.push(b) } as unknown as Platform
    const notifier = new Notifier(
      vault,
      platform,
      undefined,
      () => new Date('2027-01-14T09:00:00Z'),
      undefined,
      (d) => news.talksOn(d),
    )
    notifier.checkTalks()
    notifier.checkTalks()
    expect(sent).toEqual(['Mañana tienes 1 charla.'])
    vault.data.trash([id])
    expect(news.talksOn('2027-01-15')).toBe(0)
  })

  it('la ficha de un autor: lo que tienes y sus libros', async () => {
    const { vault, news } = await setup()
    const autor = vault.data.listFields('libro').find((f) => f.key === 'autor')!.id
    vault.data.create('libro', { [autor]: 'Huerta de Soto, Jesús' }, { title: 'Socialismo' })
    vault.data.create('libro', { [autor]: 'Otra persona' }, { title: 'Novela' })
    const a = await news.author('Jesús Huerta de Soto')
    expect(a.owned.map((b) => b.title)).toEqual(['Socialismo'])
    expect(a.works).toEqual([
      {
        title: 'Socialismo',
        year: 1992,
        url: 'https://openlibrary.org/works/OL1W',
        owned: true,
      },
    ])
  })
})
