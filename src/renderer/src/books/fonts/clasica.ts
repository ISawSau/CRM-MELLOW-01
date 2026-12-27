// Tinos (SIL Open Font License 1.1), solo el juego latino: la letra del formato clásico
// (D-135), del estilo de Times, igual en Windows, Linux y Android.
import r from '@fontsource/tinos/files/tinos-latin-400-normal.woff2?inline'
import i from '@fontsource/tinos/files/tinos-latin-400-italic.woff2?inline'
import b from '@fontsource/tinos/files/tinos-latin-700-normal.woff2?inline'
import bi from '@fontsource/tinos/files/tinos-latin-700-italic.woff2?inline'
import type { FontFaceData } from '../fonts'

const faces: FontFaceData[] = [
  { weight: 400, style: 'normal', data: r },
  { weight: 400, style: 'italic', data: i },
  { weight: 700, style: 'normal', data: b },
  { weight: 700, style: 'italic', data: bi },
]
export default faces
