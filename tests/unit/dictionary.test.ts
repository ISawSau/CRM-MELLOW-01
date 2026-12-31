import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  baseForms,
  cleanWord,
  findInBlock,
  lookupOffline,
  parseOnline,
  wordAt,
} from '@shared/dictionary'
import { DictionaryService } from '../../src/main/dictionary-service'
import { dictionaryBody } from '../support/dictionary'

const DIR = join(import.meta.dirname, '../../src/renderer/public/dict/en')
const index = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')) as string[]
const load = (n: number) =>
  Promise.resolve(readFileSync(join(DIR, `${String(n).padStart(3, '0')}.txt`), 'utf8'))
const look = async (w: string) =>
  (await lookupOffline(w, index, load)).map((e) => `${e.word}:${e.pos}`)

describe('la palabra tocada (D-152)', () => {
  const pick = (text: string, mark = '|') => {
    const at = text.indexOf(mark)
    const s = text.replace(mark, '')
    const r = wordAt(s, at)
    return r && cleanWord(s.slice(...r))
  }
  it('entera, desde cualquiera de sus letras', () => {
    expect(pick('The per|suasion, of')).toBe('persuasion')
    expect(pick('The |persuasion, of')).toBe('persuasion')
    expect(pick('The persuasion|, of')).toBe('persuasion')
    expect(pick('a well-kn|own fact')).toBe('well-known')
    expect(pick('They don’|t know')).toBe("don't")
    expect(pick('‘qu|oted’')).toBe('quoted')
    expect(pick('per\u00adsua\u00ad|sion')).toBe('persuasion')
    expect(pick('el camió|n rojo')).toBe('camión')
    expect(pick('con\ufb01|dence')).toBe('confidence')
    expect(pick('word — |— word')).toBeNull()
    expect(pick(' , | . ')).toBeNull()
  })
})

describe('diccionario inglés sin conexión (D-152)', () => {
  it('cada archivo empieza por la palabra de su índice y todo se puede leer', async () => {
    expect(index.length).toBeGreaterThan(100)
    let words = 0
    for (const [i, first] of index.entries()) {
      const lines = (await load(i)).split('\n')
      expect(lines[0]!.split('\t')[0]).toBe(first)
      words += lines.length
      expect(findInBlock(lines.join('\n'), lines.at(-1)!.split('\t')[0]!)).not.toBeNull()
    }
    expect(words).toBeGreaterThan(80_000)
  })

  it('la palabra, con su pronunciación, ejemplo y sinónimos', async () => {
    const [e] = await lookupOffline('Persuasion', index, load)
    expect(e).toMatchObject({ word: 'persuasion', pos: 'noun', ipa: 'pəˈsweɪʒ(ə)n' })
    expect(e!.senses[0]!.definition).toContain('the act of persuading')
    expect(e!.senses[1]!.synonyms).toContain('opinion')
    expect(await look('zzzzqq')).toEqual([])
    expect(await look('aaaa')).toEqual([])
  })

  it('formas irregulares y regulares llevan a su palabra', async () => {
    expect(await look('ran')).toEqual(['run:noun', 'run:verb'])
    expect(await look('saw')).toEqual(['saw:noun', 'saw:verb', 'see:noun', 'see:verb'])
    for (const [form, base] of [
      ['walked', 'walk:verb'],
      ['hoping', 'hope:verb'],
      ['hopping', 'hop:verb'],
      ['negotiated', 'negotiate:verb'],
      ['persuades', 'persuade:verb'],
      ['companies', 'company:noun'],
      ['boxes', 'box:noun'],
      ['houses', 'house:noun'],
      ['tried', 'try:verb'],
      ['visited', 'visit:verb'],
      ['agreed', 'agree:verb'],
      ['happier', 'happy:adjective'],
      ['largest', 'large:adjective'],
      ["author's", 'author:noun'],
    ])
      expect((await look(form!)).includes(base!), form).toBe(true)
    // «singing» es de «sing», no de «singe».
    expect(baseForms('singing')[0]!.word).toBe('sing')
  })
})

describe('en internet (D-152)', () => {
  it('lee la respuesta y sus traducciones, y solo enlaza a Wiktionary', () => {
    const body = JSON.parse(
      dictionaryBody('https://freedictionaryapi.com/api/v1/entries/en/dolor?translations=true')!,
    ) as { source: { url: string } }
    expect(parseOnline(body)).toMatchObject({
      status: 'ok',
      entries: [{ word: 'dolor', pos: 'noun', ipa: '/test/' }],
      translations: ['dolor', 'pena'],
      url: 'https://en.wiktionary.org/wiki/dolor',
    })
    body.source.url = 'javascript:alert(1)'
    expect(parseOnline(body).url).toBeNull()
  })

  it('prueba en minúsculas, recuerda lo buscado y avisa si falla', async () => {
    const asked: string[] = []
    let down = false
    const dict = new DictionaryService(undefined, (url) => {
      asked.push(String(url))
      if (down) return Promise.reject(new Error('sin red'))
      return Promise.resolve(new Response(dictionaryBody(String(url))))
    })
    expect(await dict.online({ word: 'Enlace', lang: 'es' })).toMatchObject({ status: 'ok' })
    expect(asked).toEqual([
      'https://freedictionaryapi.com/api/v1/entries/es/Enlace?translations=false',
      'https://freedictionaryapi.com/api/v1/entries/es/enlace?translations=false',
    ])
    await dict.online({ word: 'enlace', lang: 'es' })
    expect(asked).toHaveLength(2)
    expect(await dict.online({ word: 'nada', lang: 'es' })).toMatchObject({ status: 'none' })
    down = true
    expect(await dict.online({ word: 'otra', lang: 'es' })).toMatchObject({ status: 'error' })
    down = false
    expect(await dict.online({ word: 'otra', lang: 'es' })).toMatchObject({ status: 'none' })
    await expect(dict.online({ word: ' ', lang: 'es' })).rejects.toThrow()
    const off = new DictionaryService(null, () => Promise.reject(new Error('no debe pedir nada')))
    expect(await off.online({ word: 'enlace', lang: 'es' })).toMatchObject({ status: 'error' })
  })
})
