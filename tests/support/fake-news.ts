import { dictionaryBody } from './dictionary'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { marketBody } from './fake-markets'

const FED = 'https://www.federalreserve.gov/nota.htm'
const item = (title: string, link: string, hoursAgo: number) =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${new Date(Date.now() - hoursAgo * 3_600_000).toUTCString()}</pubDate></item>`

/** Extracto de banco inventado, con datos de la cuenta delante. */
export const FAKE_CSV = `Cuenta;ES00 0000 0000;;

Fecha operación;Fecha valor;Concepto;Importe EUR;Saldo
03/11/2026;04/11/2026;COMPRA TARJ. 1234 SUPERMERCADO DE NOMBRE BASTANTE LARGO;-45,30;1.000,00
02/11/2026;02/11/2026;GOOGLE ADS;-150,00;1.045,30
01/11/2026;01/11/2026;TRANSFERENCIA DE CLIENTE;1.200,00;1.195,30
`

/** Titulares inventados, largos a propósito, para llenar todas las pestañas de Noticias. */
const FEEDS: [string, () => string][] = [
  ['press_monetary', () => item('Federal Reserve issues FOMC statement', FED, 1)],
  [
    'news_11',
    () =>
      item(
        'El precio del oro sube a su nivel más alto en tres semanas mientras el dólar retrocede y los inversores esperan los datos de empleo',
        'https://es.investing.com/a',
        2,
      ) +
      item(
        'La inflación sube al 4 % en la eurozona, más de lo esperado',
        'https://es.investing.com/b',
        3,
      ) +
      item('La inflación baja al 2 % en Portugal', 'https://es.investing.com/c', 30),
  ],
  [
    'rss/economia.xml',
    () =>
      item(
        'El Gobierno aprueba un real decreto-ley de medidas fiscales para autónomos y vivienda',
        'https://www.expansion.com/a',
        2,
      ),
  ],
  [
    'libertaddigital',
    () =>
      item(
        'Real decreto-ley del Gobierno con medidas fiscales para autónomos y vivienda: aprueba otra subida',
        'https://www.libertaddigital.com/a',
        3,
      ),
  ],
  [
    'ara.cat',
    () =>
      item(
        'El Govern apuja els impostos i limita els lloguers a Barcelona',
        'https://www.ara.cat/a',
        5,
      ),
  ],
  [
    'juandemariana',
    () =>
      item(
        'Charla en Barcelona: Menger, el origen del dinero y la escuela austriaca en el siglo XXI',
        'https://juandemariana.org/a',
        1,
      ) +
      item('Philipp Bagus: por qué el euro no es dinero sano', 'https://juandemariana.org/b', 2),
  ],
]

export async function fakeNews(): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x').searchParams.get('u') ?? ''
    if (u.startsWith('https://openlibrary.org/'))
      return res.end(
        JSON.stringify({
          docs: [
            {
              key: '/works/OL1W',
              title: 'Dinero, crédito bancario y ciclos económicos, edición revisada y ampliada',
              first_publish_year: new Date().getFullYear(),
              author_name: ['Philipp Bagus'],
            },
          ],
        }),
      )
    if (u === FED)
      return res.end('The Committee decided to lower the target range for the federal funds rate')
    const word = dictionaryBody(u)
    if (word !== null) return res.end(word)
    const market = marketBody(u)
    if (market !== null) return res.end(market)
    res.end(FEEDS.find(([k]) => u.includes(k))?.[1]() ?? '<rss></rss>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}
