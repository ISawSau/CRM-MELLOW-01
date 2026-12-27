/** Traducciones al inglés: shared. Clave: el texto en español tal y como aparece en `t()`. */
export const shared: Record<string, string> = {
  // --- data/fields.ts: FIELD_TYPE_LABELS ---
  Texto: 'Text',
  'Texto largo con formato': 'Rich text',
  Número: 'Number',
  Moneda: 'Currency',
  Porcentaje: 'Percentage',
  Fecha: 'Date',
  'Fecha y hora': 'Date and time',
  Casilla: 'Checkbox',
  Selección: 'Select',
  'Selección múltiple': 'Multi-select',
  URL: 'URL',
  Email: 'Email',
  Teléfono: 'Phone',
  Valoración: 'Rating',
  'Lista de comprobación': 'Checklist',
  Repetición: 'Recurrence',
  Relación: 'Relation',
  Fórmula: 'Formula',
  // También es el título del bloque de cifras del informe por defecto.
  Resumen: 'Summary',
  Archivos: 'Files',
  // ROLLUP_LABELS
  Contar: 'Count',
  Sumar: 'Sum',
  // También es la calidad «Media» de vídeo (VIDEO_QUALITY).
  Media: 'Average',
  Mínimo: 'Minimum',
  Máximo: 'Maximum',
  // Colores de las opciones (tokens de OPTION_COLORS y nombres de themes.ts)
  gris: 'grey',
  melocoton: 'peach',
  melocotón: 'peach',
  terracota: 'terracotta',
  vino: 'wine',
  ambar: 'amber',
  ámbar: 'amber',
  verde: 'green',
  azul: 'blue',
  lila: 'lilac',
  // Mensajes de validación y errores de valores
  'Opción desconocida': 'Unknown option',
  'URL no válida': 'Invalid URL',
  'Teléfono no válido': 'Invalid phone number',
  'Clave no válida': 'Invalid key',
  'Valor no válido para «{label}»: {message}': 'Invalid value for “{label}”: {message}',

  // --- data/views.ts: FILTER_OP_LABELS y VIEW_KIND_LABELS ---
  contiene: 'contains',
  'no contiene': 'does not contain',
  es: 'is',
  'no es': 'is not',
  'mayor que': 'greater than',
  'mayor o igual que': 'greater than or equal to',
  'menor que': 'less than',
  'menor o igual que': 'less than or equal to',
  'antes de': 'before',
  'después de': 'after',
  entre: 'between',
  'es hoy': 'is today',
  'antes de hoy': 'before today',
  'próximos 7 días': 'next 7 days',
  'últimos 7 días': 'last 7 days',
  'este mes': 'this month',
  'está marcada': 'is checked',
  'no está marcada': 'is not checked',
  'es alguna de': 'is any of',
  'no es ninguna de': 'is none of',
  'tiene todas': 'has all of',
  'está vacío': 'is empty',
  'no está vacío': 'is not empty',
  Tabla: 'Table',
  Lista: 'List',
  Kanban: 'Kanban',
  Calendario: 'Calendar',
  Galería: 'Gallery',

  // --- data/recurrence.ts ---
  lunes: 'Monday',
  martes: 'Tuesday',
  miércoles: 'Wednesday',
  jueves: 'Thursday',
  viernes: 'Friday',
  sábado: 'Saturday',
  domingo: 'Sunday',
  '{items} y {last}': '{items} and {last}',
  'Cada día': 'Every day',
  'Cada {n} días': 'Every {n} days',
  'Cada semana': 'Every week',
  'Cada {n} semanas': 'Every {n} weeks',
  'Cada mes': 'Every month',
  'Cada {n} meses': 'Every {n} months',
  'Cada año': 'Every year',
  'Cada {n} años': 'Every {n} years',
  '{base}, el día {day}': '{base}, on day {day}',
  '{base} (según calendario)': '{base} (on schedule)',
  '{base} (al completar)': '{base} (on completion)',

  // --- data/format-value.ts ---
  Sí: 'Yes',
  No: 'No',
  VERDADERO: 'TRUE',
  FALSO: 'FALSE',

  // --- data/formula.ts (mensajes de FormulaError, se traducen en su constructor) ---
  'La fórmula es demasiado larga (máximo {max} caracteres).':
    'The formula is too long (maximum {max} characters).',
  'Falta cerrar unas comillas.': 'A quotation mark is not closed.',
  'Carácter no válido: «{c}».': 'Invalid character: “{c}”.',
  'La fórmula es demasiado compleja.': 'The formula is too complex.',
  'La fórmula tiene demasiados niveles.': 'The formula has too many levels.',
  'Falta cerrar un paréntesis.': 'A bracket is not closed.',
  'Falta cerrar el paréntesis de {name}.': 'The bracket of {name} is not closed.',
  'La función {name} no existe.': 'The function {name} does not exist.',
  'La fórmula está incompleta.': 'The formula is incomplete.',
  'No se esperaba «{token}».': 'Unexpected “{token}”.',
  'Se esperaba un número y llegó «{value}».': 'Expected a number but got “{value}”.',
  'Se esperaba una fecha y llegó «{value}».': 'Expected a date but got “{value}”.',
  'El resultado no es un número válido.': 'The result is not a valid number.',
  '{name} necesita {n} argumento.': '{name} needs {n} argument.',
  '{name} necesita {n} argumentos.': '{name} needs {n} arguments.',
  '{name} necesita entre {min} y {max} argumento.':
    '{name} needs between {min} and {max} argument.',
  '{name} necesita entre {min} y {max} argumentos.':
    '{name} needs between {min} and {max} arguments.',
  'REDONDEAR admite de 0 a 10 decimales.': 'REDONDEAR accepts 0 to 10 decimal places.',
  'No existe ningún campo «{key}».': 'There is no field “{key}”.',
  'División entre cero.': 'Division by zero.',
  'Operador desconocido «{op}».': 'Unknown operator “{op}”.',
  'Error en la fórmula.': 'Error in the formula.',

  // --- home.ts: HOME_CARD_LABELS ---
  'Notas recientes y fijadas': 'Recent and pinned notes',
  'Tareas de hoy y atrasadas': 'Today’s and overdue tasks',
  'Hay elementos repetidos en Inicio.': 'There are duplicate items on Home.',

  // --- profile.ts ---
  'Zona horaria no válida': 'Invalid time zone',
  'Imagen no válida': 'Invalid image',

  // --- ipc.ts (validación) ---
  'Nombre de carpeta no válido': 'Invalid folder name',
  'Demasiados campos': 'Too many fields',
  'Archivo demasiado grande': 'File too large',
  'Miniatura demasiado grande': 'Thumbnail too large',

  // --- reports.ts: BLOCK_LABELS, GROUP_LABELS y plantilla por defecto ---

  // --- analysis.ts: RANGE_LABELS, DIMENSION_LABELS, WIDGET_LABELS ---
  Hoy: 'Today',

  // --- meta.ts: ACCOUNT_STATUS_LABELS y BREAKDOWNS ---

  // --- meta-metrics.ts: grupos, métricas, columnas y conjuntos de columnas ---
  Acciones: 'Actions',
  // Columna «Inicio» (fecha de inicio): ver columnLabel() en metric-format.ts.
  Fin: 'Ends',

  // --- metric-format.ts ---

  // --- platforms.ts: CSV_FIELDS y DATE_FORMATS ---

  // --- tools.ts: VIDEO_PRESETS, VIDEO_FITS, VIDEO_QUALITY, PDF_LEVELS y parseRanges ---
  Alta: 'High',

  // --- themes.ts ---
  Oscuro: 'Dark',
  Claro: 'Light',
  'Color no válido': 'Invalid colour',
  'Hay temas repetidos.': 'There are duplicate themes.',
  'Un tema propio no puede usar el id de uno predefinido.':
    'A custom theme cannot use the id of a built-in one.',
  'Texto sobre el fondo': 'Text on the background',
  'Texto sobre las superficies': 'Text on surfaces',
  'Texto secundario sobre el fondo': 'Secondary text on the background',
  'Texto secundario sobre las superficies': 'Secondary text on surfaces',
  'Texto tenue sobre el fondo': 'Faint text on the background',
  'Texto de acento sobre el fondo': 'Accent text on the background',
  'Texto sobre el botón de acento': 'Text on the accent button',
  'Numeración sobre el fondo': 'Numbering on the background',
  'Correcto sobre el fondo': 'Success on the background',
  'Error sobre el fondo': 'Error on the background',
  'Aviso sobre el fondo': 'Warning on the background',
  'Etiqueta {color}': 'Option label: {color}',
  tema: 'theme',
  'No es un JSON válido.': 'This is not valid JSON.',
  'El tema no es válido ({detail}).': 'The theme is not valid ({detail}).',
  'Crea un tema de colores para mi app de escritorio Mellow Reader.':
    'Create a colour theme for my desktop app Mellow Reader.',
  'Lo que quiero: {wish}': 'What I want: {wish}',
  'Responde SOLO con un JSON con exactamente esta estructura (mismas claves):':
    'Reply ONLY with a JSON with exactly this structure (same keys):',
  'Reglas:': 'Rules:',
  '- Colores en formato #rrggbb (minúsculas). Solo "line", "lineStrong" y "shadow" pueden ser rgba(r, g, b, a).':
    '- Colours in #rrggbb format (lowercase). Only "line", "lineStrong" and "shadow" can be rgba(r, g, b, a).',
  '- "scheme" es "dark" o "light" según el fondo.':
    '- "scheme" is "dark" or "light" depending on the background.',
  '- Contraste mínimo 4,5:1 entre cada texto y su fondo: text, textMuted, textFaint, accentText, index, success, danger y warning sobre bg; onAccent sobre accent; y en "options", text sobre bg.':
    '- Minimum contrast of 4.5:1 between each text and its background: text, textMuted, textFaint, accentText, index, success, danger and warning on bg; onAccent on accent; and in "options", text on bg.',
  '- "radius" son píxeles de redondeo de esquinas (0 a 24).':
    '- "radius" is the corner rounding in pixels (0 to 24).',
}
