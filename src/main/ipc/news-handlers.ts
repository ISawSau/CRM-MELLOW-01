import type { NewsService } from '../news/news-service'
import type { IpcHandlers } from './run'

type NewsChannel = Extract<keyof IpcHandlers, `news:${string}`>
export type NewsHandlers = Pick<IpcHandlers, NewsChannel>

/** Noticias de bolsa, oro y bancos centrales (D-139). */
export function createNewsHandlers(news: NewsService): NewsHandlers {
  return {
    'news:list': () => news.list(),
    'news:refresh': ({ force }) => news.refresh(force),
    'news:setSettings': (s) => news.setSettings(s),
  }
}
