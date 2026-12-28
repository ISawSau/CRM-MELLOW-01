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
    'news:save': ({ id, note }) => news.save(id, note),
    'news:unsave': ({ id }) => news.unsave(id),
    'news:addTalk': ({ id, title, date }) => news.addTalk(id, title, date),
    'news:author': ({ name }) => news.author(name),
  }
}
