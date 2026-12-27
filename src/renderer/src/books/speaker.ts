import { speechChunks } from '@shared/text-search'
import { call } from '../lib/ipc'
import { isMobile } from '../lib/platform'

/**
 * Leer en voz alta (D-137) con las voces del sistema, sin internet: en el escritorio con
 * `speechSynthesis` (solo voces locales); en Android, con su motor de voz a través del
 * motor de la app. Va frase a frase, así se puede parar o cambiar la velocidad al momento.
 */

function voices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis
  if (!synth) return Promise.resolve([])
  // Las voces en línea mandarían el texto del libro a un servidor: solo las locales.
  const local = () => synth.getVoices().filter((v) => v.localService)
  if (local().length) return Promise.resolve(local())
  return new Promise((r) => {
    const done = () => {
      clearTimeout(timer)
      synth.removeEventListener('voiceschanged', done)
      r(local())
    }
    const timer = setTimeout(done, 1500)
    synth.addEventListener('voiceschanged', done)
  })
}

const base = (l: string) => l.toLowerCase().split(/[-_]/)[0]!

export class Speaker {
  private run = 0

  /** Lee un párrafo; «done» al acabarlo, «stopped» si se para y «none» si no hay voz. */
  async say(
    text: string,
    lang: string | null,
    rate: () => number,
  ): Promise<'done' | 'stopped' | 'none'> {
    const run = ++this.run
    const language = lang || document.documentElement.lang || 'es'
    const available = isMobile() ? [] : await voices()
    if (!isMobile() && !available.length) return 'none'
    const voice =
      available.find((v) => v.lang.toLowerCase() === language.toLowerCase()) ??
      available.find((v) => base(v.lang) === base(language))
    for (const chunk of speechChunks(text)) {
      if (run !== this.run) return 'stopped'
      const r = isMobile()
        ? await call('books:speak', { text: chunk, lang: language, rate: rate() }).catch(
            () => 'none' as const,
          )
        : await this.utter(chunk, language, voice, rate())
      if (run !== this.run) return 'stopped'
      if (r !== 'done') return r
    }
    return 'done'
  }

  private utter(
    text: string,
    lang: string,
    voice: SpeechSynthesisVoice | undefined,
    rate: number,
  ): Promise<'done' | 'stopped' | 'none'> {
    return new Promise((r) => {
      const u = new SpeechSynthesisUtterance(text)
      u.lang = voice?.lang ?? lang
      if (voice) u.voice = voice
      u.rate = rate
      u.onend = () => r('done')
      u.onerror = (e) => r(e.error === 'canceled' || e.error === 'interrupted' ? 'stopped' : 'none')
      window.speechSynthesis.speak(u)
    })
  }

  stop(): void {
    this.run++
    if (isMobile()) void call('books:stopSpeaking').catch(() => {})
    else window.speechSynthesis?.cancel()
  }
}
