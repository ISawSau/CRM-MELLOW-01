/** Lo que contesta FreeDictionaryAPI.com (D-152), para los tests: solo conoce unas palabras. */
export function dictionaryBody(url: string): string | null {
  const m = /^https:\/\/freedictionaryapi\.com\/api\/v1\/entries\/(en|es)\/([^?]+)\?/.exec(url)
  if (!m) return null
  const word = decodeURIComponent(m[2]!)
  const known: Record<string, { definition: string; es?: string[] }> = {
    'es:enlace': { definition: 'link, connection' },
    'en:ipsum': { definition: 'A word that is only online, made up for the tests.' },
    'en:dolor': { definition: 'Alternative spelling of dolour', es: ['dolor', 'pena'] },
    'en:Linea': { definition: 'A line, in the tests.' },
  }
  const k = known[`${m[1]}:${word}`]
  return JSON.stringify({
    word,
    entries: k
      ? [
          {
            language: { code: m[1], name: m[1] },
            partOfSpeech: 'noun',
            pronunciations: [{ type: 'ipa', text: '/test/', tags: [] }],
            forms: [],
            senses: [
              {
                definition: k.definition,
                tags: [],
                examples: ['An example, long enough to take more than one line on a phone.'],
                quotes: [],
                synonyms: [],
                antonyms: [],
                translations: (k.es ?? []).map((w) => ({
                  language: { code: 'es', name: 'Spanish' },
                  word: w,
                })),
                subsenses: [],
              },
            ],
            synonyms: [],
            antonyms: [],
          },
        ]
      : [],
    source: {
      url: `https://en.wiktionary.org/wiki/${word}`,
      license: { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
    },
  })
}
