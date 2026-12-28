import { books } from './books'
import { common } from './common'
import { data } from './data'
import { money } from './money'
import { reading } from './reading'
import { news } from './news'
import { finance } from './finance'
import { fixes } from './fixes'
import { main } from './main'
import { screens } from './screens'
import { shared } from './shared'
import { shell } from './shell'
import { sync } from './sync'
import { theme } from './theme'

/** Diccionario inglés completo (español → inglés). */
export const EN: Record<string, string> = {
  ...common,
  ...shared,
  ...main,
  ...screens,
  ...shell,
  ...data,
  ...theme,
  ...books,
  ...sync,
  ...finance,
  ...news,
  ...money,
  ...reading,
  ...fixes,
}
