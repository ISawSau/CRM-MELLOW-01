import { bookFormat } from '@shared/books'
import { fileUrl } from '../data/files'
import { call } from '../lib/ipc'
import { ebookText } from './frame'
import { pdfText } from './pdf'

/** Saca el texto de un libro y lo guarda (para buscar y para saber sus páginas, D-147). */
export async function prepareText(
  readerUrl: string,
  b: { fileId: string; name: string; size: number },
  live: () => boolean,
): Promise<void> {
  const sections = await (
    bookFormat(b.name) === 'pdf'
      ? pdfText(b.fileId, b.size)
      : fetch(fileUrl(b.fileId))
          .then((r) => r.arrayBuffer())
          .then((data) => ebookText(readerUrl, b.name, data))
  )
    // Un libro que no se puede leer se guarda vacío: no se intenta cada vez.
    .catch(() => [])
  if (live()) await call('books:saveText', { fileId: b.fileId, sections }).catch(() => {})
}
