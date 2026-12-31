# Decisiones técnicas

Registro de las decisiones relevantes y su motivo. Las más recientes, al final.

---

## Fase 0 · Cimientos (02/10/2026)

### D-001 · Versiones base

Electron 44 (Chromium 152, Node 24.21), electron-vite 5, Vite 7, React 19, TypeScript 6.0, Vitest 5, Playwright 1.63, electron-builder 26.

- **Vite 7 y no 8:** electron-vite 5 (la última estable) solo admite Vite ≤ 7. `@vitejs/plugin-react` 5.2 es compatible con ambos.
- **TypeScript 6.0 y no 7:** typescript-eslint 8 exige TypeScript < 6.1.
- **Node 24 LTS** (`.nvmrc`): es la versión de Node que lleva Electron 44 por dentro, así los tests y la app usan la misma. En Arch es el paquete `nodejs-lts-krypton`.

### D-002 · Proyecto montado a mano, sin plantilla

Se crean solo los archivos necesarios en lugar de usar `create-electron-vite`, para no arrastrar ejemplos ni configuración que no se usa.

### D-003 · SQLite cifrada: better-sqlite3-multiple-ciphers con alias `better-sqlite3`

- En `package.json`, `better-sqlite3` es un alias de npm de `better-sqlite3-multiple-ciphers`. Drizzle importa `better-sqlite3` por su nombre; con el alias recibe la versión con cifrado sin parches.
- Cifrado en modo SQLCipher 4 (`cipher='sqlcipher'`, `legacy=4`) con clave en bruto de 32 bytes: no se aplica el PBKDF2 de SQLCipher porque la derivación ya la hace Argon2id.
- Verificado: el archivo no tiene la cabecera "SQLite format" y una clave errónea da `SQLITE_NOTADB`.
- El paquete trae binarios **N-API** precompilados (válidos para Node y Electron a la vez), así que no hace falta recompilar para Electron ni tener compilador. `npmRebuild: false` en electron-builder. Los tests de Vitest se ejecutan con Node normal.

### D-004 · Argon2id con hash-wasm

El Node de Electron no incluye `crypto.argon2` (Electron usa BoringSSL; comprobado: `ERR_CRYPTO_ARGON2_NOT_SUPPORTED`). Se usa hash-wasm (MIT, WebAssembly, sin módulo nativo).

Parámetros: 128 MiB, 3 pasadas, paralelismo 1 (~1 s en un portátil; ~0,9 s medido en la máquina de CI). Supera el mínimo de OWASP (19 MiB, 2 pasadas). Se guardan en `vault.json`, así que se pueden subir más adelante sin romper bóvedas.

### D-005 · Esquema de claves: clave maestra con dos ranuras

Cambia la SPEC §5 (aprobado por el usuario el 02/10/2026):

- Una **clave maestra** aleatoria de 32 bytes cifra todo. Nunca se guarda en claro.
- En `vault.json` hay dos **ranuras**: la clave maestra cifrada con AES-256-GCM bajo una clave derivada de la contraseña (Argon2id), y otra bajo una clave derivada de la clave de recuperación. Cada ranura lleva como datos asociados el id de la bóveda, la generación de clave y el nombre de la ranura, así que no se puede copiar entre bóvedas.
- La clave de la base de datos es `HKDF-SHA256(clave maestra, "crm-mellow/db/v1")`. Los archivos (fase 4) usarán otra subclave.
- **Cambiar la contraseña** solo vuelve a cifrar la ranura: es instantáneo y `crm.db` no se toca.
- **Rotar la clave** genera una clave maestra nueva, re-cifra `crm.db` (`PRAGMA rekey`) y genera una clave de recuperación nueva. Orden a prueba de cortes: copia de seguridad → `vault.json.pending` → re-cifrado → sustitución de `vault.json`. Si se corta a medias, el siguiente desbloqueo lo detecta y lo completa.
- Las contraseñas se normalizan a Unicode NFC antes de derivar, para que una "ñ" escrita en Windows y en Linux dé la misma clave.

### D-006 · Clave de recuperación

160 bits aleatorios en base32 de Crockford: 32 caracteres en 8 grupos de 4 (`XXXX-XXXX-…`). Sin letras ambiguas; al escribirla se aceptan minúsculas, espacios y guiones, y se corrigen I/L→1 y O→0.

### D-007 · Contraseña: solo un mínimo de 8 caracteres

`MIN_PASSWORD_LENGTH = 8` en `src/shared/ipc.ts`, sin ninguna otra regla (ni mayúsculas, ni números, ni símbolos): "aaaaaaaaaa" o "11111111" son válidas. Confirmado por el usuario el 02/10/2026, después de explicarle que una contraseña de 4 cifras ("2021") solo tiene 10.000 combinaciones y se podría adivinar en pocas horas con el archivo de la bóveda en la mano. Un test cubre los dos ejemplos.

### D-008 · `.lock` con latido

El `.lock` guarda equipo, PID, id de instancia, hora de apertura y un latido que se actualiza cada 30 s. Un lock sin latido en 2 minutos se considera abandonado (la app se cerró por un corte de luz, por ejemplo). Un lock reciente de otro equipo avisa y permite forzar. El lock se toma al desbloquear y se suelta al bloquear o cerrar.

### D-009 · Migraciones propias sobre SQL de drizzle-kit

- `drizzle-kit generate` crea el SQL en `drizzle/` a partir de `src/main/db/schema.ts`. Vite lo incrusta en el bundle (`import.meta.glob`), así que no hay que empaquetar la carpeta.
- Un ejecutor propio (`src/main/db/migrate.ts`) las aplica en orden, cada una en su transacción, y registra cada una en `_migrations`.
- **Antes de migrar una base de datos con datos**, copia `crm.db` y `vault.json` a `backups/AAAAMMDD-HHMMSS-antes-de-migrar-vX-a-vY/`. La copia incluye el `vault.json` del momento para que se pueda abrir con la contraseña válida entonces.
- `vault.json` guarda `schemaVersion`. Una app que conoce menos migraciones se niega a abrir la bóveda.

### D-010 · Endurecimiento de Electron

Además de lo que pide CLAUDE.md:

- La interfaz se sirve desde un protocolo propio `app://crm` (no `file://`), con la CSP en cabecera y bloqueo de rutas que salen de la carpeta de la interfaz.
- CSP de producción: `default-src 'none'`, scripts y estilos solo de `'self'`, sin `unsafe-inline` ni `unsafe-eval`, sin conexiones externas.
- El renderer no puede hacer ninguna petición de red: un filtro de `webRequest` cancela todo lo que no sea `app://crm`. Toda la red (Meta, Google…) la hará el proceso principal.
- Sesión solo en memoria (`partition: 'crm'`, sin caché): Chromium no guarda cookies, localStorage ni caché de la interfaz en disco.
- **Corrector ortográfico desactivado** en todas las sesiones en el momento de crearlas: Chromium descargaba diccionarios de `redirector.gvt1.com` (Google) al arrancar, y esa petición no pasa por `webRequest`. Detectado con el registro de red; ahora un test lo vigila.
- Todos los permisos del navegador denegados; descargas bloqueadas; `window.open` y la navegación externa bloqueados (los enlaces `https` y `mailto` se abren en el navegador del sistema).
- IPC: solo se aceptan mensajes de la ventana principal y de `app://crm`; entrada validada con zod; el preload expone solo `invoke` y `on` sobre una lista blanca.
- Las rutas de disco que acepta el IPC son solo las elegidas en el selector nativo de carpetas (o la última bóveda), para que una interfaz comprometida no pueda crear ni abrir carpetas arbitrarias.
- La clave de recuperación se copia al portapapeles desde el proceso principal y se borra a los 60 s si sigue ahí.
- Bloqueo automático por inactividad (15 min por defecto), y también al suspender el equipo o bloquear la sesión.
- Empaquetada: sin menú (y sin DevTools), y se niega a arrancar con `--remote-debugging-port` o `--inspect`.
- **Fuses:** RunAsNode, NODE_OPTIONS, `--inspect` y privilegios de `file://` desactivados; solo se carga código desde `app.asar` con verificación de integridad; cifrado de cookies activado. `scripts/verificar-fuses.mjs` lo comprueba en CI.

Chromium sigue escribiendo cachés internas (GPU, estado de la sesión por defecto) en la carpeta de datos de la app (`~/.config/CRM-Mellow`, `%APPDATA%\CRM-Mellow`). No contienen datos de usuario: la interfaz usa la sesión en memoria y los datos solo pasan por el proceso principal. Ahí está también `config.json`, con la ruta de la última bóveda.

### D-011 · Instaladores: NSIS para Windows; pacman y AppImage para Linux (Arch)

Cambia la SPEC §2: el usuario usará Arch, así que el `.deb` se sustituye por un paquete **pacman** (`.pacman`, se instala con `sudo pacman -U`). Se mantiene el **AppImage** como opción portable que no necesita instalarse.

- `productName` sin espacios (`CRM-Mellow`): con `/opt/CRM Mellow`, el sandbox SUID de Chromium falla (`execvp: /opt/CRM`). Detectado al probar el paquete en Arch. El nombre visible sigue siendo "CRM Mellow".
- Las dependencias pacman se declaran a mano: las de electron-builder por defecto incluyen paquetes que ya no existen en Arch (`http-parser`, `libappindicator-gtk3`).
- Sandbox de Chromium en Arch: el script de instalación del paquete deja `chrome-sandbox` sin SUID si el kernel permite user namespaces (el kernel normal de Arch), y lo pone SUID si no (p. ej. `linux-hardened`). La app nunca se ejecuta con `--no-sandbox`. El AppImage necesita user namespaces (no admite SUID).
- NSIS por usuario (sin pedir permisos de administrador). Desinstalar no borra nada de la bóveda.
- **Instalador de Windows sin firmar:** firmar cuesta dinero. SmartScreen avisará la primera vez.
- Verificado en un contenedor de Arch: instalación con pacman, dependencias resueltas, `ldd` sin bibliotecas que falten, autoprueba correcta (pacman y AppImage) y desinstalación limpia.

### D-012 · Autoprueba de la instalación

`crm-mellow --autoprueba` crea una bóveda temporal con los parámetros reales, la bloquea y la desbloquea, comprueba que no quedan `-wal`, `-shm` ni `.lock`, la borra y devuelve el código 0 o 1. Sirve para verificar el paquete en CI (Playwright no puede controlar la app empaquetada porque los fuses lo impiden, como debe ser) y al usuario para comprobar una instalación.

### D-013 · CI en GitHub Actions

- En cada PR y push a `main`: lint, tipos, formato, tests unitarios y tests de interfaz con el sandbox activado (en el runner de Ubuntu se permiten los user namespaces en lugar de usar `--no-sandbox`).
- En cada push a `main` (y a mano desde Actions): instalador de Windows en `windows-latest` y paquetes de Linux en `ubuntu-latest`, con verificación de fuses y autoprueba de la app empaquetada. Después, en un contenedor de Arch real: script de instalación, `pacman -U` y autoprueba.
- En Windows, el CI usa el mismo `scripts/instalar-windows.ps1` que el usuario, para que quede probado en un Windows real.
- Coste cero en un repo privado: la cuenta gratuita incluye 2.000 minutos al mes y 500 MB de almacenamiento de artefactos (medido en GB-hora a lo largo del mes); sin método de pago, al agotarse se bloquea en lugar de cobrar (documentación de GitHub, consultada el 02/10/2026). Los instaladores se guardan 5 días para no llenar el almacenamiento.

### D-014 · Scripts de instalación de un comando

- `scripts/instalar-arch.sh`: pacman (repositorios oficiales) + `npm ci` + descarga verificada de Electron + tests. Usa `-Syu` porque Arch no admite actualizaciones parciales. No se ejecuta como root.
- `scripts/instalar-windows.ps1`: winget (Git y Node.js LTS solo si faltan) + `npm ci` + Electron + tests. Guardado en UTF-8 con BOM para que Windows PowerShell 5.1 lea bien las tildes.
- Los dos se prueban en CI (Windows real y contenedor de Arch).
- Los scripts de instalación de las dependencias están desactivados (D-021). Electron 44 descarga su binario al usarse por primera vez, y los dos scripts lo descargan explícitamente al instalar.

### D-015 · Formato español

`Intl` con `es-ES` y `useGrouping: 'always'`: con la regla de CLDR, `es-ES` no agrupa los números de 4 cifras ("1234,56" en lugar de "1.234,56").

### D-016 · Avisos de `npm audit`

4 avisos moderados en esbuild antiguo dentro de drizzle-kit (servidor de desarrollo de esbuild). drizzle-kit solo se usa en desarrollo para generar el SQL y no arranca ese servidor; no llega a la app. Se revisará al actualizar drizzle-kit.

### D-017 · Sistema de temas

- Un tema es un objeto `{ id, name, scheme, colors }` con un valor para cada token semántico de `docs/DESIGN.md`, validado con zod (los colores solo pueden ser `#rrggbb` o `rgba(...)`). Se aplica escribiendo variables CSS en `<html>` (CSSOM, compatible con la CSP sin `unsafe-inline`).
- Predefinidos: `oscuro` (por defecto) y `claro`. Un test exige contraste AA en ambos.
- Pensado para el editor de temas de la fase 12: un tema propio será un objeto más, guardado en la bóveda y validado con el mismo esquema.
- La apariencia (tema y densidad) se guarda dentro de la bóveda, no en `config.json`, porque CLAUDE.md solo permite guardar fuera la ruta de la bóveda. Antes de desbloquear se usa la apariencia por defecto.

### D-018 · Cifras con Archivo

La versión empaquetada de DM Sans no tiene cifras tabulares (se comprobó con fontTools: no tiene la función `tnum` y los dígitos tienen anchos distintos). Las cifras que deben alinearse usan Archivo, que sí las tiene (`--font-numeric`, clase `.num`).

### D-019 · Paleta Ctrl+K sin el diálogo de Radix

cmdk trae `Command.Dialog`, basado en Radix Dialog, que inyecta una etiqueta `<style>` (react-remove-scroll) que la CSP bloquearía. Se usa `Command` dentro de un modal propio (overlay, Escape y devolución del foco). Los tests de interfaz fallan si aparece cualquier error de consola o violación de la CSP durante el flujo completo.

### D-020 · Navegación sin router

En la fase 0 la sección activa es un estado de React. Las secciones futuras muestran en qué fase llegan. Se añadirá un router cuando el motor de datos (fase 1) necesite rutas con parámetros. *Fase 1:* no hizo falta; basta con la sección y el registro abierto en el estado (ver D-035).

### D-021 · `ignore-scripts=true` en `.npmrc`

Detectado al instalar en el Windows del usuario: npm 11 ejecuta `node-gyp rebuild` en `better-sqlite3` (deduce ese script porque el paquete trae un `binding.gyp`) e intenta compilar SQLite con Visual Studio. Sin las herramientas de C++, `npm ci` falla. En el CI no se notaba porque los runners de GitHub sí tienen compilador.

Esa compilación no sirve para nada: el paquete carga primero su binario N-API precompilado (`prebuilds/win32-x64.node`, `linux-x64.node`). Así que en `.npmrc`:

- `ignore-scripts=true`: ninguna dependencia ejecuta scripts al instalarse. `npm run …` y `npm test` siguen funcionando.
- Ventaja de seguridad: los scripts de instalación son el vector típico de los ataques a la cadena de suministro de npm. npm 12 ya los bloquea por defecto.
- Comprobado tras una instalación limpia: sin carpeta `build/` de SQLite, con tests unitarios y de interfaz, empaquetado, fuses y autoprueba correctos.
- No hace falta Visual Studio ni Python para desarrollar.

### D-022 · Página de descarga en GitHub Releases

El usuario no quiere escribir comandos de desarrollo para usar la app. Los instaladores ya existían, pero solo estaban en Actions (dentro de un zip y durante 5 días).

- Al cerrar cada fase se sube la versión en `package.json` (fase 0 → 0.1.0, fase 1 → 0.2.0…). En el siguiente push a `main`, si la versión no está publicada y han pasado todos los tests e instaladores, el CI crea la versión `vX.Y.Z` en Releases con el `.exe`, el `.pacman`, el AppImage, `SHA256SUMS.txt` y las instrucciones de `.github/notas-version.md`.
- Los Releases son gratis y no cuentan para los 500 MB de almacenamiento de Actions.
- Arch: el usuario prefiere el paquete pacman (una línea, `sudo pacman -U`) al AppImage. El AppImage se publica como alternativa sin instalación.
- **Prueba del instalador de Windows en CI** (`scripts/probar-instalador-windows.ps1`): instala el `.exe` en silencio, comprueba el ejecutable y los accesos directos del escritorio y del menú Inicio, abre la app instalada con `--autoprueba`, desinstala y comprueba que no queda nada.
- Sin actualización automática: con el repositorio privado, la app necesitaría un token para consultar Releases, y CLAUDE.md prohíbe guardar credenciales fuera de la base de datos cifrada (y tampoco tendría sentido ponerlo en el código). Se puede reconsiderar si el repositorio pasa a público.

### D-023 · Marca: logo y editor «yellowmellow» (v0.1.1)

- Petición del usuario tras instalar la v0.1.0: el editor debe ser **yellowmellow** y el logo, su foto de perfil.
- `author` en `package.json` es el editor que muestra Windows (Configuración → Aplicaciones y propiedades del `.exe`). El paquete pacman lleva `packager = yellowmellow`.
- El aviso de SmartScreen seguirá diciendo «Editor: desconocido»: ese nombre solo aparece con un instalador firmado, y el certificado cuesta dinero (CLAUDE.md: cero costes).
- La prueba del instalador de Windows comprueba también el editor en el registro de desinstalación y en las propiedades del `.exe`.
- Se publica como v0.1.1 (versión de corrección dentro de la fase 0).

## Fase 1 · Motor de datos

### D-024 · Una tabla genérica de registros con valores en JSON

- `records` guarda todos los registros de todas las entidades; los valores van en una columna JSON con el **id** del campo como clave. Renombrar un campo o cambiar su clave para fórmulas no toca los datos.
- `field_defs` define los campos (tipo, configuración, orden, visible, obligatorio, de sistema). `links` guarda las relaciones; `views`, las vistas; `history`, el historial de cada registro.
- Los campos de sistema (el título y el contenido de una nota) se pueden renombrar y ocultar, pero no borrar.
- Borrar un campo lo marca como eliminado; sus valores se conservan y se puede restaurar. Ninguna acción de la interfaz destruye datos sin pasar por la papelera.
- Las dos migraciones nuevas solo crean tablas. Al abrir una bóveda de la v0.1.x, la copia de seguridad automática previa a migrar se hace igualmente (`backups/antes-de-migrar-v1-a-v3`).

### D-025 · Filtros en SQL y en JavaScript, con un test que los compara

- Los filtros sobre campos guardados se traducen a SQL (aprovechan los índices). Los de fórmulas, resúmenes y relaciones se evalúan en JavaScript tras calcular los valores.
- Las dos implementaciones deben dar exactamente el mismo resultado: un test recorre todos los tipos de campo y operadores sobre datos de ejemplo (tildes, `%` y `_`, negativos, cambio de día en Madrid…) y compara ambos caminos.
- El orden se hace siempre en JavaScript con `Intl.Collator('es')`: «Ñu» va detrás de «nube», las tildes no cuentan y los vacíos van al final en ambos sentidos.
- Las comparaciones de texto no distinguen mayúsculas ni tildes («campana» encuentra «Campaña»): en SQL con la función `crm_norm`, registrada en cada conexión.

### D-026 · Búsqueda global con FTS5 sin tildes

- Tabla `search_fts` con `tokenize='unicode61 remove_diacritics 2'`, actualizada en cada escritura. Indexa el título y los campos de texto, texto largo y las etiquetas de las opciones.
- Cada palabra se busca como prefijo y entre comillas, así lo que escribe el usuario nunca se interpreta como sintaxis de FTS5.
- Lo que está en la papelera no sale en la búsqueda.

### D-027 · Parser de fórmulas propio

- En lugar de una librería genérica (SPEC mencionaba expr-eval), un parser pequeño propio. Así se garantiza por diseño lo que pide CLAUDE.md: no existe acceso a propiedades (`.` o `[]`), campos y funciones se buscan en `Map` (nombres como `constructor` no existen), las funciones son una lista cerrada y hay límites de longitud, tokens y profundidad.
- Sintaxis cercana a Excel en español: funciones `SI`, `Y`, `O`, `NO`, `REDONDEAR`, `ABS`, `MIN`, `MAX`, `SUMA`, `PROMEDIO`, `LARGO`, `CONCATENAR`, `MAYUSC`, `MINUSC`, `HOY`, `DIAS`, `ESBLANCO`; argumentos con `;` (o `,`); `&` une textos; `VERDADERO` y `FALSO`.
- Los decimales se escriben con punto (`1.21`): la coma ya separa argumentos. Se explica en el propio editor de fórmulas.
- Dividir entre cero da error («#ERROR» en la tabla, con el motivo al pasar el ratón), no infinito.

### D-028 · Tabla propia con TanStack Virtual

- SPEC preveía TanStack Table. Su versión actual (v9) es nueva y su valor está en ordenar, filtrar y agrupar en el cliente, que aquí hace el motor. Lo que queda (columnas, anchos, selección, teclado) es poco código propio.
- `@tanstack/react-virtual` pinta solo las filas visibles: miles de registros sin perder fluidez.
- Teclado: flechas para moverse, Intro para editar, Escape para cancelar, Espacio para las casillas. El título y la selección quedan fijos al desplazar en horizontal.

### D-029 · Calendario propio

- FullCalendar añade sus estilos con JavaScript en `<head>`, que la CSP estricta bloquea. La vista mensual propia es poco código y respeta el diseño: semana de lunes a domingo, hoy resaltado, doble clic en un día crea un registro con esa fecha y arrastrar cambia la fecha (en «fecha y hora» se conserva la hora local de Madrid).

### D-030 · Texto con formato con Tiptap

- Tiptap 3 (MIT) con `injectCSS: false`: sus estilos base van en `data.css`, sin `<style>` inyectado. Barra con negrita, cursiva, tachado, títulos, listas, cita, código y enlace.
- Los enlaces solo pueden ser `https:` o `mailto:`. Se abren con Ctrl+clic en el navegador del sistema (el proceso principal vuelve a comprobar el protocolo).
- Se guarda el documento JSON y su texto plano (para buscar, exportar y las tarjetas). El proceso principal recalcula el texto plano desde el documento.

### D-031 · Deshacer y rehacer en memoria

- Pila de 100 acciones en el proceso principal: crear, editar, relacionar, duplicar, enviar a la papelera y restaurar. Borrar para siempre no se puede deshacer y lo avisa un diálogo de confirmación.
- La pila vive mientras la bóveda está desbloqueada; al bloquear se vacía, como en cualquier editor.
- Ctrl+Z dentro de un campo de texto deshace el texto, no los datos.

### D-032 · Exportar CSV fuera de la bóveda

- CLAUDE.md dice que los datos solo viven en la bóveda. La exportación a CSV (SPEC §6) es la excepción explícita: solo ocurre cuando el usuario pulsa «Exportar CSV» y elige dónde guardarlo en el diálogo del sistema. La app nunca escribe ese archivo por su cuenta.
- Formato para Excel en español: `;`, coma decimal sin separador de miles, UTF-8 con BOM y saltos CRLF. Los textos que empiezan por `=`, `+`, `-` o `@` se escapan con un apóstrofo para que Excel no los ejecute como fórmula.

### D-033 · Colores de las opciones como tokens del tema

- Las opciones de selección guardan un nombre de color (gris, melocotón, terracota, vino, ámbar, verde, azul, lila), no un valor. Cada tema define el fondo y el texto de cada color, y un test comprueba el contraste AA en todos los temas. Los temas propios de la fase 12 tendrán que definirlos también.

### D-034 · Chromium en español de España

- `--lang=es-ES` al arrancar: los selectores nativos de fecha muestran dd/mm/aaaa y la semana empieza en lunes. Los números se escriben a la española (`1.234,56`) y se leen con `parseNumberEs`.

### D-035 · Navegación y ficha sin router

- La sección activa y el registro abierto son estado de React. La búsqueda de Ctrl+K abre un resultado yendo a su sección con la ficha abierta. Suficiente mientras no haya enlaces profundos entre secciones.

## Fase 2 · Clientes e inicio

### D-036 · Relaciones inversas con un solo vínculo guardado

- Un campo de relación puede ser el inverso de otro (`inverseOf`): «Contactos» del cliente muestra los vínculos de «Cliente» del contacto. El vínculo se guarda una sola vez, en el campo directo; el inverso lo lee y escribe desde el otro lado. Así nunca se desincronizan.
- Si un lado admite un solo registro (un contacto pertenece a un cliente), enlazarlo desde el otro lado lo desengancha del anterior.
- Deshacer guarda una foto exacta de los vínculos afectados antes y después, así que restaura también los desenganches.
- La entidad de destino y el campo del que es inverso no cambian tras crearse: se ignoran si llegan en una edición.
- Al crear una relación en Ajustes → Campos se ofrece crear su inverso en la otra entidad.

### D-037 · Siembra incremental por versiones

- Cada entidad tiene una versión de siembra y cada campo o vista indica desde cuál existe. Al abrir una bóveda antigua se añade solo lo que falta. Un campo cuya clave ya existe (aunque esté eliminado) no se toca, así se respetan los cambios del usuario.
- La marca antigua `data.seeded.nota = true` cuenta como versión 1. La fase 2 añade «Cliente» a Notas (versión 2) y las entidades Clientes y Contactos.
- Los campos inversos se siembran al final, cuando ya existe su campo directo (aunque sea de otra entidad).

### D-038 · Pipelines como campos de selección

- Un pipeline es un campo de selección con `pipeline: true`: las opciones son las etapas (nombre, color y orden editables) y se ve en un kanban agrupado por él. «+ Vista → Pipeline nuevo…» crea el campo con cuatro etapas de partida, su vista kanban y abre la edición de etapas. «Editar etapas» está en la barra del kanban.
- Reutiliza el motor (filtros, orden, historial, deshacer, CSV) sin tablas nuevas.

### D-039 · Perfil dentro de la base de datos cifrada

- El perfil (nombre, empresa, NIF, dirección, email, teléfono, web, IBAN, moneda y zona horaria) es un ajuste de la bóveda validado con zod.
- La foto se recorta y reduce a 256 × 256 px en la interfaz y se guarda como JPEG en data URL (máx. 400 000 caracteres), dentro de la base de datos cifrada. Los archivos grandes llegan en la fase 4 con su almacén cifrado.
- La zona horaria del perfil manda en los filtros relativos («hoy», «últimos 7 días», «este mes»), en el calendario y en los campos de fecha y hora.

### D-040 · Idioma de Chromium en Linux

- En Linux Chromium ignora `--lang` y toma el idioma de las variables de entorno. El proceso principal pone `LANGUAGE=es_ES:es` antes de arrancar Chromium. Chromium solo trae el idioma `es` (no `es-ES`), que basta para dd/mm/aaaa y la semana desde el lunes; los formatos propios de la app usan siempre `es-ES`.

## Fase 3 · Tareas y briefs

### D-041 · Repeticiones con cálculo propio

- SPEC preveía rrule. Las reglas que pide (diaria, semanal en días concretos, mensual, anual, cada N) caben en unas decenas de líneas sobre fechas de calendario, con tests de los casos difíciles (31 → 28 de febrero, 29 de febrero, cada 2 semanas, fin de año). Así no hay dependencia ni conversiones de zona horaria: «el lunes» es el lunes en la zona del perfil.
- La regla es un valor estructurado (frecuencia, intervalo, días, día del mes y modo), validado con zod, no un texto RRULE.
- **Al completar:** al pasar el estado a una opción «Fin» se crea la siguiente tarea, contando desde su fecha límite y nunca antes de mañana. **Según calendario:** al abrir la bóveda y cada hora, cada tarea pendiente con la fecha pasada genera la siguiente desde hoy (la vencida se queda como atrasada).
- La regla pasa a la tarea nueva y la anterior deja de generar: reabrir y volver a cerrar no duplica. La nueva copia los vínculos (cliente, brief…), vuelve a la primera etapa y desmarca la checklist.
- Completar y la creación de la siguiente son una sola acción para Ctrl+Z.
- Qué campos usa: el de repetición, la primera fecha de la entidad (la fecha límite) y el primer campo de selección con opciones «Fin» (el estado).

### D-042 · Checklist y repetición como tipos de campo

- Ambos son tipos del motor (no campos especiales de Tareas): cualquier entidad puede usarlos. La checklist se guarda como lista de elementos con id, texto y marca; en tablas y tarjetas se ve como progreso «2/5»; en fórmulas vale la fracción completada (0–1); su texto entra en la búsqueda.
- Se editan en la ficha (no en la celda de la tabla).

### D-043 · Opciones «Fin» y primera etapa por defecto

- Las opciones de una selección pueden marcarse como «Fin» (Hecha, Aprobado, Archivado). Lo usan los avisos de tareas, las vistas Hoy y Atrasadas y las repeticiones.
- Un registro nuevo empieza en la primera etapa de cada pipeline (una tarea nueva está «Pendiente»; un cliente nuevo, «Prospecto»).

### D-044 · Plantillas de brief como ajuste

- Las plantillas se guardan como ajuste de la bóveda (nombre y secciones con título, tipo e indicación), validadas con zod. Crear un brief desde una plantilla genera el documento de Tiptap con un título por sección, la indicación en cursiva y una lista vacía en las secciones de tipo lista.
- Cambiar una plantilla no toca los briefs ya creados: el contenido es del brief.

## Fase 4 · Archivos y creatividades

### D-045 · Almacén de archivos cifrado y deduplicado

- Cada archivo se guarda una vez en `files/<2 primeros>/<id>.bin`. El id es un HMAC-SHA256 del contenido con una clave de la bóveda: deduplica sin revelar el hash real, que permitiría comprobar si la bóveda contiene un archivo conocido.
- AES-256-GCM por bloques de 1 MiB. Cada bloque usa un nonce propio (base aleatoria + número de bloque) y autentica la cabecera, su posición y si es el último: no se puede manipular, reordenar ni truncar sin que se note. Se puede leer cualquier trozo descifrando solo sus bloques.
- La clave de archivos es aleatoria y se guarda dentro de la base de datos cifrada (`files.key`). Rotar la clave maestra recifra la base de datos y, con ella, esa clave; los archivos no hay que tocarlos.
- Importar va por bloques (archivos grandes sin cargarlos en memoria) y escribe en un temporal que se renombra al final.
- Limpieza: un archivo que ya no usa ningún registro (ni en la papelera ni en sus versiones) se borra pasado un día. Se ejecuta al abrir la bóveda y al vaciar la papelera.

### D-046 · Protocolo vault:// y miniaturas con Chromium

- La interfaz ve los archivos con `vault://file/<id>` y `vault://thumb/<id>`. El proceso principal los descifra al vuelo, admite rangos (avanzar en los vídeos) y nunca escribe nada en claro en el disco. Solo responde con la bóveda abierta y con ids que existen. La CSP solo añade `vault:` a `img-src` y `media-src`.
- Solo se sirven tal cual imágenes que Chromium muestra, vídeo y audio. El resto (SVG incluido) sale como binario, con `nosniff` y `sandbox`.
- Las miniaturas y medidas (ancho, alto, duración) las calcula la interfaz con canvas y `<video>` la primera vez que se ve el archivo, y se guardan cifradas en `thumbs/`. No hacen falta sharp ni ffmpeg hasta la fase 9 (comprimir). Para dibujar en canvas sin «contaminarlo», el protocolo responde con CORS solo para el origen de la app.
- Añadir archivos: el diálogo del sistema (cualquier tamaño, leído por bloques) o arrastrar y soltar (hasta 512 MB por archivo, enviado por IPC). La interfaz nunca envía rutas del disco: así una interfaz comprometida no podría leer archivos arbitrarios del equipo.
- «Guardar una copia» exporta el archivo descifrado donde el usuario elija (acción explícita, como el CSV; D-032).

### D-047 · Versiones manuales

- «Guardar versión» copia los valores actuales del registro (v1, v2…) con una nota. La pestaña Versiones compara cada versión con la actual (el texto, línea a línea) y permite restaurarla. Restaurar es una edición normal: se puede deshacer y queda en el historial.
- Son manuales a propósito: el historial ya guarda cada cambio; una versión marca un momento con sentido (lo que se lanzó). Se usarán para el rendimiento por versión (fase 7).
- Las versiones se borran con el registro y sus archivos siguen protegidos de la limpieza mientras exista alguna versión que los use.

### D-048 · Crear desde una vista hereda sus filtros

- Un registro creado en una vista con filtros sencillos (casilla marcada, «es hoy», una sola opción) nace cumpliéndolos. Por ejemplo, una creatividad creada en «Swipe file» ya es referencia y una tarea creada en «Hoy» vence hoy.

## Fase 5 · Sincronización y copias

### D-049 · Generaciones y contador de cambios, sin fusión

- El destino guarda `sync.json` con una generación que crece en cada subida. Cada equipo guarda en su base de datos cifrada la generación que tiene y un contador de cambios (lo incrementa el motor en cada cambio).
- Nube más nueva y sin cambios aquí: se descarga. Cambios aquí y nube igual: se sube. Las dos cosas a la vez: conflicto. El usuario elige con cuál quedarse y la otra versión se guarda como copia de seguridad (SPEC: sin fusión en la v1).
- La base de datos que se sube ya lleva su nueva generación, así el otro equipo la conoce al descargarla. `sync.json` se escribe al final; si la subida falla, se deshace la generación local para reintentarlo.
- Conectar un destino nuevo no cuenta lo que ya hay como pendiente: si el destino está vacío se sube igualmente, y si tiene datos de otro equipo se descargan (lo de aquí queda en `backups/`).
- Un destino con otra bóveda (otro `vaultId`) se rechaza.

### D-050 · Comprobar la nube después de desbloquear

- La SPEC decía «antes de desbloquear». El token de Google solo puede vivir en la base de datos cifrada (CLAUDE.md), así que no se puede leer sin desbloquear. La comprobación se hace justo después, con un límite de 30 s para no dejar la pantalla esperando sin conexión. Si hay que descargar, la bóveda se cambia y se reabre sola con la misma clave.
- Si la base de datos descargada no se abre con la clave actual (se cambió o rotó la contraseña en el otro equipo), la bóveda queda bloqueada para entrar con la contraseña actual.

### D-051 · Google Drive con credenciales propias del usuario

- OAuth 2.0 para apps de escritorio según la documentación oficial: redirección a un puerto local (`http://127.0.0.1:puerto`), PKCE con S256, `state`, `access_type=offline` y el permiso `drive.file` (la app solo ve lo que crea).
- El id de cliente y el secreto los crea el usuario en su proyecto de Google Cloud (gratis) y se guardan en la base de datos cifrada. Así no hay credenciales en el repositorio (CLAUDE.md) ni un proyecto compartido con límites ajenos.
- Verificado: en modo de pruebas el token de actualización caduca a los 7 días. Publicada (en producción) y con solo permisos no sensibles, no hace falta verificación de Google. Ajustes lo explica paso a paso.
- Subidas: simples hasta 5 MB y reanudables por trozos de 8 MB (múltiplo de 256 KB) por encima, como indica la documentación de Drive. Todo vive en una carpeta propia «CRM Mellow · <id>».
- Sin cuenta de Google en este entorno, el cliente se prueba contra un Drive simulado que reproduce las llamadas documentadas (búsqueda, carpetas, subida multipart, reanudable, PATCH, descarga y borrado), y el inicio de sesión se prueba de punta a punta con un navegador simulado (PKCE, state y canje del código).

### D-052 · Carpeta como destino alternativo

- Además de Drive, cualquier carpeta del equipo sirve de destino, con escrituras atómicas. Cubre el USB que menciona la SPEC, un disco de red y otros programas de sincronización. Lo prueban los tests con dos «equipos» que comparten una carpeta.
- La carpeta no puede estar dentro de la bóveda ni contenerla.

### D-053 · Cuándo se sincroniza

- Al desbloquear, al bloquear (manual o por inactividad), al salir de la app (con un minuto de margen), cada 30 minutos si hay cambios y con el botón de la barra de estado. Al suspender el equipo no hay tiempo de subir: se sube la próxima vez. La barra de estado muestra si hay cambios sin subir, si se está sincronizando, los errores y los conflictos.


## Fase 6 · Meta I

### D-054 · Graph API v26.0, token de usuario del sistema con `ads_read` y solo lectura

- Comprobado en la documentación oficial (octubre de 2026): la versión vigente es la **v26.0** (publicada el 29/07/2026; la v25.0 sigue disponible hasta julio de 2028). Está fijada en `META_API_VERSION`.
- Conexión con un **token de un usuario del sistema** del Business Manager con el permiso **`ads_read`** (lectura de campañas, conjuntos, anuncios e Insights). Se valida con `GET /me` y se listan las cuentas con `GET /me/adaccounts`. El token (y la clave secreta de la app, opcional, para `appsecret_proof` = HMAC-SHA256 del token con la clave, en hexadecimal) solo se guardan en la base de datos cifrada y nunca vuelven a la interfaz.
- El token viaja en la cabecera `Authorization: Bearer`, nunca en la URL; a las URL de paginación que devuelve Meta se les quita el `access_token`.
- **Solo lectura por construcción:** el cliente (`src/main/meta/graph.ts`) no tiene un método genérico de escritura. Solo hace GET y `POST /act_…/insights`, que crea un informe asíncrono de Insights y no modifica nada. Un test comprueba que no se hace ninguna otra petición que no sea GET.
- **Sin `GET /?ids=…` (corrección, octubre de 2026):** el changelog de la v26.0 dice «Root requests using `GET /?ids=...` return an error. Use per-object requests or supported batching». La lectura de las creatividades de los anuncios usaba esa petición múltiple, y como va antes que Insights, la cuenta se quedaba «Aún sin datos» con el error de Meta. Ahora cada creatividad se pide por su ruta (`GET /{creative_id}?fields=…&thumbnail_width=320&thumbnail_height=320`) y solo las nuevas. Una creatividad borrada o sin acceso (código 100) se salta y no frena las métricas; los límites, el token y la red sí detienen la sincronización con su error. El cliente rechaza cualquier petición a la raíz o con `ids`, y la API simulada de los tests responde a `/?ids=` con el mismo error que Meta.

### D-055 · Campos de Insights: núcleo fijo y opcionales que se caen solos

- Campos comprobados en la referencia de Ads Insights: `spend`, `impressions`, `reach`, `frequency`, `clicks`, `inline_link_clicks`, `inline_link_click_ctr`, `cpm`, `cpc`, `actions`, `action_values`, `purchase_roas`, `video_play_actions`, `video_p25…p100_watched_actions`, `video_30_sec_watched_actions`, `results`, `cost_per_result`, `attribution_setting`, y a nivel de anuncio las clasificaciones de calidad, interacción y conversión.
- Como los campos cambian entre versiones, solo un núcleo es obligatorio. Los demás (únicos de enlace, ThruPlay, vídeo, resultados, clasificaciones…) se piden y, si Meta responde con un error 100 que nombra uno, se quita y se repite la petición sin él.
- Se usa `use_unified_attribution_setting=true` para obtener los mismos resultados que Ads Manager (la atribución configurada en cada conjunto).
- Se guarda la respuesta cruda de acciones y valores (JSON), una tabla normalizada `ad_actions` (entidad, día, tipo de acción, número y valor) y el catálogo `ad_action_types`, para usar cualquier acción en las métricas calculadas de la fase 7. Compras, añadidos al carrito y pagos iniciados toman el primer tipo presente de `omni_*`, el estándar y el del píxel, para no contar dos veces el mismo evento.

### D-056 · Tipos de cambio directamente del BCE

- En lugar de un servicio intermedio (Frankfurter), se descargan los XML oficiales del BCE (`eurofxref-hist.xml` la primera vez, `eurofxref-hist-90d.xml` después), gratis, sin clave y desde la fuente. Se guardan en `fx_rates` (5 años) y los días sin publicación (fines de semana y festivos TARGET) usan el último tipo anterior.
- Los importes se guardan en la moneda de la cuenta y se convierten al mostrar, día a día con el tipo de cada fecha. Si una moneda no la publica el BCE, se muestra en la de la cuenta y la interfaz lo avisa.
- Presupuestos: Meta los da en la unidad mínima de la moneda; se dividen entre 100 salvo en las monedas con «offset» 1 de la tabla oficial de Meta (CLP, COP, CRC, HUF, ISK, IDR, JPY, KRW, PYG, TWD, VND).

### D-057 · Ventana de sincronización, histórico asíncrono y límites

- Cada sincronización descarga la estructura y las métricas diarias (niveles cuenta, campaña, conjunto y anuncio) desde el último día descargado menos la ventana de atribución (7 días por defecto, de 1 a 28) hasta hoy, en la zona horaria de la cuenta y en trozos de 10 días. Así se rellena cualquier hueco y se recogen las conversiones atribuidas tarde. Las filas de cada trozo se sustituyen enteras.
- Al activar una cuenta: primero los últimos 30 días y después el histórico hasta el límite documentado («la fecha de inicio no puede ser de hace más de 37 meses»), o desde la creación de la cuenta si es más reciente, con informes asíncronos (`POST /insights` → `report_run_id`, estado `async_status` hasta «Job Completed», resultados en `/{report_run_id}/insights`). Cada mes y nivel es un trozo guardado en `ad_jobs`: si se cierra la app, sigue donde lo dejó (los informes caducan a los 30 días; a partir de 25 se piden de nuevo). Un trozo que falla se reintenta tres veces y después queda marcado para reintentarlo a mano.
- Límites: se leen `X-FB-Ads-Insights-Throttle`, `X-Ad-Account-Usage` y `X-Business-Use-Case-Usage`. Por encima del 75 % de uso se frena antes de cada llamada y por encima del 95 % se espera lo que indique Meta (mínimo un minuto). Los errores de límite (4, 17, 32, 613, 80000–80014) y los transitorios se reintentan con espera exponencial (2 s, 4 s, 8 s… hasta 5 min). Un token caducado o sin permisos (190, 10, 200) para la sincronización y se avisa.
- La sincronización corre en el proceso principal con E/S asíncrona y escrituras por trozos en transacciones cortas, sin bloquear la interfaz. Un utility process necesitaría abrir otra conexión a la base de datos cifrada con la clave; no compensa con este volumen.
- Las miniaturas de las creatividades (las URL de Meta caducan) se descargan y se guardan cifradas en la bóveda; la limpieza de archivos sin usar las respeta.

### D-058 · Cuentas en tabla propia y qué cuenta como cambio para sincronizar equipos

- Las cuentas publicitarias viven en `ad_accounts` (con el estado de sincronización) y no como entidad del motor de datos: sus datos vienen de Meta y no se editan. La asignación a un cliente es un campo `client_id`; la ficha del cliente muestra sus cuentas.
- Los datos de Meta se pueden volver a descargar, así que no cuentan como cambios para la sincronización entre equipos (no provocan conflictos). Sí cuentan conectar o desconectar, activar cuentas, asignarlas a clientes y los ajustes.
- Las fechas de las métricas son las de la zona horaria de cada cuenta (como en Ads Manager): unos datos diarios no se pueden repartir en otra zona. Las horas (sincronizaciones, inicio y fin de campañas) se muestran en la zona de la app.
- Para los tests de interfaz, la app acepta una API de Meta y un BCE falsos con `CRM_TEST_GRAPH_URL`, `CRM_TEST_ECB_URL` y `CRM_TEST_META_POLL_MS`, solo sin empaquetar. Sin cuenta publicitaria en este entorno, el cliente se ha probado contra una API simulada que reproduce las respuestas documentadas.

## Fase 7 · Meta II

### D-059 · Métricas con clave corta, fórmulas propias con el parser seguro

- Cada métrica tiene una clave corta que sirve de columna y de nombre en las fórmulas (`gasto`, `compras`, `roas`, `hook_rate`…). Cualquier acción de Meta se usa como `acc_<tipo>` (número) y `val_<tipo>` (valor), con los puntos del tipo cambiados por `_`. Las acciones que una fila no tiene valen 0.
- El proceso principal suma por días (con la conversión de moneda de cada día) y la interfaz calcula las derivadas y las métricas propias con el mismo parser seguro de las fórmulas de campos (sin `eval`, D-027). Una división entre cero deja la celda vacía.
- Los porcentajes van ya en tanto por cien (un CTR de 1,5 % vale 1.5), como en Ads Manager; las métricas propias con formato porcentaje siguen la misma regla.
- El hold rate es configurable (por defecto `thruplays / impresiones * 100`), como pedía la SPEC (§10, cuestión abierta).

### D-060 · Presets de columnas y formato condicional

- Cuatro presets de serie (Rendimiento, Ecom rendimiento, Creatividades, Entrega y configuración) que no se modifican: se guardan copias. Los propios guardan columnas, orden y reglas de formato condicional (mayor que, menor que, entre; con los colores de las etiquetas, que ya cumplen el contraste AA en cada tema). Todo en los ajustes cifrados de la bóveda.

### D-061 · Alcance y frecuencia del periodo, pedidos a Meta

- El alcance, la frecuencia y los clics únicos no se pueden sumar por días. Si las columnas los usan, la app los pide a Meta para el periodo exacto (`/{campaña|conjunto|cuenta}/insights` sin `time_increment`, por filas y para el total) y los guarda en `ad_range_stats`. Sin conexión, se ven vacíos.

### D-062 · Desgloses activables por cuenta y nivel

- Edad (`age`), sexo (`gender`), país (`country`), plataforma (`publisher_platform`), ubicación (`publisher_platform,platform_position`) y dispositivo (`impression_device`), combinaciones comprobadas en la documentación de desgloses. Se guardan en `ad_breakdowns` (sumables: gasto, impresiones, clics y acciones).
- Al activar uno se descarga para todo lo que ya hay con informes asíncronos por meses (los mismos `ad_jobs`, con su desglose) y después en cada sincronización. Al desactivarlo se borran sus datos. La interfaz avisa de que multiplican el volumen.
- La documentación avisa de que, desde agosto de 2026, `impression_device` puede no estar disponible de forma síncrona en algunas cuentas; los informes asíncronos sí lo dan.

### D-063 · Última edición significativa con el historial de actividad

- `GET /act_…/activities` (AdActivity: `event_type`, `event_time`, `object_id`) devuelve por defecto una semana. Cuentan como significativos los cambios de presupuesto, puja, segmentación, optimización, creatividad y calendario, y las creaciones; no los cambios de estado ni de nombre. Se lee desde la última vez en cada sincronización.
- Para lo anterior a la conexión se muestra la fecha de última actualización (`updated_time`) marcada como «aprox.», con la explicación en la propia celda.

### D-064 · Vínculo creatividad-anuncio

- Tabla `creative_links` (creatividad, anuncio, origen). Manual: desde la ficha de la creatividad se busca el anuncio y se elige. Automático: si el nombre del anuncio contiene el **código** de la creatividad (campo nuevo, como palabra) o encaja con una **convención de nombres** configurable (`{cliente}_{angulo}_{formato}_v{version}`; `{*}` vale cualquier cosa) con una sola creatividad. Lo que se desvincula a mano queda marcado para que el automático no lo rehaga.
- Con los vínculos: rendimiento de la creatividad (ficha) y ranking por etiqueta (Campañas → Creatividades). Una creatividad con dos etiquetas cuenta en las dos. Las cuentas en otras monedas se convierten día a día; si falta un tipo de cambio, esos importes se dejan fuera y se avisa.
- Pendiente: la coincidencia por hash de imagen (Meta usa su propio `image_hash`, que no coincide con el HMAC de la bóveda) y el rendimiento por versión.

### D-065 · Moneda del cliente

- Si la cuenta está asignada a un cliente con el campo «Moneda» relleno, la tabla de esa cuenta usa esa moneda; si no, la global de Campañas → Ajustes.

## Fase 8 · Análisis

### D-066 · Gráficas con ECharts en canvas y paleta validada

- Apache ECharts 6 (Apache-2.0), importado por módulos (líneas, barras, rejilla, tooltip, leyenda y accesibilidad) con el renderizador canvas. El tooltip también va en canvas (`renderMode: 'richText'`): el modo HTML mete estilos en línea que la CSP estricta bloquea.
- Paleta categórica de ocho tonos en orden fijo, una versión para temas claros y otra para oscuros (los mismos tonos), elegida según la luminancia del fondo del tema. Validada con el validador de la guía de visualización contra el fondo de los dos temas: pasa banda de luminosidad, croma, separación para daltonismo (ΔE ≥ 8 entre vecinos) y visión normal. En el tema claro cuatro tonos quedan por debajo de 3:1 con el fondo, así que cada gráfica tiene vista de tabla, leyenda y etiquetas directas en las barras.
- Un solo eje en cada gráfica, líneas de 2 px, el periodo anterior en discontinua y el color sigue a la serie (no al orden). La gráfica se repinta al cambiar de tema.

### D-067 · Un motor de consultas para dashboards, comparativas y alertas

- `analysis:query` suma las métricas diarias de las cuentas activadas con un filtro (todo, cliente, cuenta, campaña, creatividad o etiqueta) y agrupa por día, semana (de lunes), mes, cuenta, cliente, campaña, creatividad o etiqueta. Compara con el periodo anterior o con el mismo del año anterior. Los grupos que no caben se suman en «Otros». Las métricas derivadas y las propias se calculan en la interfaz con el mismo motor de la tabla (D-059).
- El alcance y la frecuencia no se ofrecen aquí: no se pueden sumar entre días ni entre cuentas.
- Las fechas son las de cada cuenta (como en Ads Manager); con cuentas en varias zonas horarias, el «día» de cada una es el suyo.

### D-068 · Dashboards en los ajustes de la bóveda

- Lista de dashboards con sus widgets (cifra, líneas, barras, tabla y ranking), cada uno con métrica, agrupación, periodo y ancho. Uno global por defecto («General») y los que se creen, globales o de un cliente. Se guardan cifrados en los ajustes y cuentan como cambio para la sincronización entre equipos.

### D-069 · Alertas que solo avisan dentro de la app

- Cada alerta: datos (todo, un cliente o una cuenta), métrica, mayor o menor que un umbral y ventana de días completos sin contar hoy. Se comprueban tras cada sincronización con Meta y al guardarlas.
- Cada aviso se guarda en `alert_events` con una copia de la alerta, uno por alerta y día de cierre del periodo (no se repite cada hora). Se ven en Análisis → Alertas, con un contador en la barra lateral y en Inicio, y se marcan como vistos al abrir Alertas. No hay notificaciones fuera de la app (SPEC §1).

### D-070 · Inicio con Meta

- La tarjeta «Gasto y ROAS» de Inicio (prevista para la fase 6) y la de alertas usan el mismo motor: gasto de hoy, 7 y 30 días y ROAS de 30 días de todas las cuentas, en la moneda de visualización.

## Fase 9 · Negocio

### D-071 · Facturación: el CRM registra facturas, no las emite

- En España el software que emite facturas tiene que cumplir el reglamento Verifactu (RD 1007/2023). Con el RD-ley 15/2025 es obligatorio desde el 1 de enero de 2027 para quien paga el impuesto de sociedades y desde el 1 de julio de 2027 para el resto. El CRM no emite facturas: se emiten con un programa que cumpla la norma y aquí se **registran** (número, cliente, concepto, fechas, base, IVA, total calculado, moneda, estado y PDF adjunto). Antes de ampliar este módulo para emitir facturas hay que volver a revisar la norma.
- Entidades nuevas del motor: **Factura** (estados Pendiente, Cobrada y Vencida; vistas Todas, Pendientes de cobro, Por estado y calendario de Vencimientos) y **Gasto** (concepto, cliente, fecha, importe, moneda, categoría y recibo). Al cliente se le añaden el **acuerdo** (fee fijo mensual, porcentaje del gasto, por proyecto o una combinación), el porcentaje acordado y las relaciones inversas.
- Resumen por cliente (sección Facturación):
  - lo **facturado**, por fecha de emisión;
  - lo **cobrado**, por fecha de cobro;
  - lo **pendiente** y lo **vencido**, de todas las fechas, al tipo de cambio de hoy;
  - los **gastos** asociados;
  - la **inversión** en Meta de sus cuentas;
  - lo **previsto** por el acuerdo: el fee mensual prorrateado por los días del periodo (mes medio de 365/12 días) y el porcentaje sobre la inversión;
  - el **beneficio**, que es lo cobrado menos los gastos.
- Todo se convierte a la moneda de visualización con el tipo del BCE de cada fecha (D-056). Si falta un tipo, el importe no se suma y se avisa.

### D-072 · Documentos: los archivos sueltos de la bóveda

- Entidad nueva **Documento** (nombre, tipo, cliente, fecha, archivos y notas), con su sección en la barra lateral y la relación inversa en la ficha del cliente. Ahí se guardan los informes generados y los resultados de las herramientas, cifrados como cualquier archivo de la bóveda (D-044). También sirve para contratos y otros documentos.

### D-073 · FFmpeg empaquetado y verificado por huella

- Para el vídeo hace falta FFmpeg. El paquete npm `ffmpeg-static` descarga el binario en un script de instalación, y los scripts de npm están desactivados (D-021). Por eso `scripts/descargar-ffmpeg.mjs` descarga el mismo binario y lo verifica antes de guardarlo en `vendor/ffmpeg/`, que está fuera de git. El script se ejecuta en CI, en los scripts de instalación y a mano.
  - El binario sale de la versión b6.1.1 de github.com/eugeneware/ffmpeg-static: FFmpeg 7 con x264, compilado por John Van Sickle para Linux y por Gyan Doshi para Windows.
  - Se comprueba su SHA-256 contra las huellas fijadas en el propio script.
- Va en el instalador fuera del asar (`resources/ffmpeg/`), con el texto de su licencia (GPL-3.0) en `resources/licencias/`. Es un programa aparte que la app ejecuta y no se enlaza con ella. El código fuente de FFmpeg está en ffmpeg.org/releases y en la versión b6.1.1 de ffmpeg-static.
- Seguridad:
  - Se lanza sin shell y con argumentos que salen de presets cerrados.
  - Solo lee los vídeos que el usuario elige. Un vídeo soltado sobre la ventana llega por su `File` real: el preload saca la ruta con `webUtils.getPathForFile` y la manda por un canal que no está en la lista blanca de la interfaz, así que una interfaz comprometida no puede pedir rutas inventadas.
  - Al guardar en la bóveda, la salida se escribe en `<bóveda>/.herramientas/`, se cifra al importarla y se borra. Esa carpeta se vacía también al bloquear.
- Presets:
  - **Comprimir:** mismo formato, con el lado mayor limitado a 1.920 px.
  - **Formatos de Meta:** 9:16 (1080×1920), 1:1 (1080×1080) y 4:5 (1080×1350). Si el vídeo no encaja, se recorta para llenar o se añaden bandas negras.
  - **Codificación:** H.264 con CRF 20, 24 o 28 según la calidad, y AAC a 128 kb/s o sin sonido. Lleva `faststart` y se quitan los metadatos.
  - El avance se lee de `-progress` y la conversión se puede cancelar.

### D-074 · Imágenes con el canvas de Chromium (sin sharp)

- La SPEC preveía sharp para comprimir imágenes. El canvas de Chromium ya hace lo necesario: decodifica JPEG, PNG, WebP, GIF y AVIF, redimensiona con suavizado de alta calidad y codifica JPEG, PNG y WebP con calidad ajustable. Además no añade módulos nativos que compilar en cada plataforma.
- `createImageBitmap` respeta la orientación EXIF de las fotos del móvil. Al volver a codificar se pierden los metadatos (EXIF, GPS), que es lo deseable al mandar imágenes a terceros. Al pasar a JPEG, el fondo transparente se rellena de blanco.

### D-075 · PDF en la interfaz con pdf-lib y pdf.js (sin Ghostscript)

- **Unir** y **dividir** por rangos («1-3, 5, 8-»; vacío: una página por PDF) con pdf-lib (MIT).
- **Comprimir** tiene tres niveles:
  - **Ligera:** reescribe el archivo con flujos de objetos, sin pérdida.
  - **Media y fuerte:** pintan cada página con pdf.js (Apache-2.0) a 150 o 100 ppp y la guardan como JPEG (calidad 0,75 o 0,6). Reducen mucho los PDF con fotos, pero el texto deja de poder seleccionarse, y la interfaz lo avisa.
  - Si el resultado no es más pequeño, se guarda el original.
- No se usa Ghostscript: tiene licencia AGPL (o comercial) y otro binario de decenas de MB, y lo que aporta sobre esto no compensa.
- pdf.js corre en el hilo principal de la interfaz: la CSP no permite workers (`worker-src 'none'`), así que se le da el módulo del worker ya cargado (`globalThis.pdfjsWorker`). La versión 6 no usa `eval`, y las fuentes se pintan como trazos (`disableFontFace`), sin inyectar estilos.
- Las dos librerías son dependencias de desarrollo: Vite las mete en el código de la interfaz y se cargan solo al usarlas. Así no entran en el instalador como módulos de Node, ni el canvas nativo opcional de pdf.js.

### D-076 · Informes en PDF: HTML con gráficas SVG impreso por Chromium

- Las plantillas son una lista de bloques: portada, cifras clave, evolución diaria, barras, tabla, comparativa, texto fijo y comentarios del periodo. Se guardan cifradas en los ajustes de la bóveda (`reports.templates`) y cuentan como cambio para la sincronización. Viene una de serie, «Informe mensual».
- Al generar se eligen plantilla, cliente (o todas las cuentas), periodo, moneda (por defecto la del cliente o la de visualización) y comentarios. Las cifras salen del motor de Análisis (D-067) con las métricas propias y el hold rate configurados.
- El proceso principal construye un HTML A4 con todo dentro:
  - los estilos;
  - las fuentes de la app en base64;
  - las gráficas en SVG, hechas con ECharts en modo servidor con la paleta validada del tema claro.
- El HTML se imprime con `printToPDF` en una ventana oculta, que:
  - no tiene JavaScript;
  - usa una sesión propia solo en memoria;
  - bloquea todas las peticiones salvo la del propio documento (`informe://`);
  - aplica una CSP sin scripts.
- El texto del usuario (comentarios, nombres de clientes y campañas) se escapa.
- El PDF se guarda como Documento del cliente (tipo Informe), se ve en la propia página (pdf.js) y se puede exportar.

### D-077 · La autoprueba de la instalación cubre la fase 9

- `crm-mellow --autoprueba` comprueba también que FFmpeg arranca y tiene x264, que ECharts genera SVG y que la impresión a PDF funciona. Así el CI lo prueba en cada instalador de Windows y Linux y en Arch.

## Fase 10 · Gmail

### D-078 · Gmail en solo lectura, sin guardar correo

- **Permiso:** `gmail.readonly`, comprobado en la documentación oficial de la API v1. El permiso mínimo `gmail.metadata` no admite el parámetro de búsqueda `q`, y sin él no se pueden encontrar los hilos de unas direcciones concretas. No se pide ningún permiso que envíe, modifique o borre correo. Enviar desde el CRM queda para más adelante (SPEC §7.12).
- **Cuenta de Google:**
  - Se usa el mismo proyecto de Google Cloud que Drive (D-051): si Drive está conectado se reutiliza su id de cliente; si no, se escribe uno.
  - `gmail.readonly` es un permiso restringido. La guía de Google exime de verificación las apps de uso personal (menos de 100 usuarios): se publica en producción y se acepta el aviso de «app no verificada». En producción el token de actualización no caduca a los 7 días, como sí pasa en modo de pruebas.
  - El token se guarda en la base de datos cifrada. Al desconectar se revoca en Google.
- **Qué se busca:**
  - Las direcciones de los campos de email del registro y, en un cliente, también las de sus contactos (hasta 20).
  - La búsqueda es `{from:x to:x cc:x …}`: las llaves son el operador «O» de la búsqueda oficial de Gmail.
  - Se piden 15 hilos por página con `threads.list` y cada hilo con `threads.get` en formato `metadata` (solo las cabeceras From y Subject y los extractos), 5 a la vez.
  - El cuerpo del correo no se descarga: «Abrir en Gmail» lleva al hilo en el navegador.
- **Límites:** según la documentación, 6.000 unidades por minuto y usuario; `threads.list` cuesta 10 unidades y `threads.get` 40, así que una página son 610. Ante un 429 o `rateLimitExceeded` se pide esperar un minuto. Si la API no está activada en el proyecto, se explica cómo activarla. Con un 401 se renueva el token una vez.
- **Sin copia local:** el correo no se guarda en la bóveda ni en disco. Los hilos se piden al abrir la ficha y se guardan 5 minutos en memoria («Actualizar» los vuelve a pedir). La caché se borra al bloquear.
- **Pruebas:** sin cuenta de Google en este entorno, se prueba contra un Google simulado (token, revoke, perfil, `threads.list` con la búsqueda y `threads.get`), en tests unitarios y de interfaz, con el consentimiento del navegador simulado.

## Fase 11 · X y LinkedIn

### D-079 · LinkedIn por su API de publicidad, en solo lectura

- **Gratis con aprobación:** la Advertising API de LinkedIn no cuesta dinero, pero hay que solicitarla en el portal de desarrolladores. Con el nivel de desarrollo ya se pueden leer las cuentas que administra el usuario, que es todo lo que necesita una app personal. Solo se piden `r_ads` y `r_ads_reporting` (lectura): nada que cree o modifique campañas.
- **Versión y llamadas**, comprobadas en la documentación oficial actual (versión `202609`, cabeceras `LinkedIn-Version` y `X-Restli-Protocol-Version: 2.0.0`):
  - `GET /rest/adAccounts?q=search` y `GET /rest/adAccounts/{id}/adCampaigns?q=search`, paginadas con `pageSize` y `pageToken` (`metadata.nextPageToken`).
  - `GET /rest/adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY` con `dateRange` y `accounts` en sintaxis Rest.li y la lista de `fields` (máximo 20). Esta llamada no pagina y corta en 15.000 filas, así que se pide en trozos de 90 días.
  - Campos: `costInLocalCurrency` (texto), `impressions`, `clicks`, `landingPageClicks`, `externalWebsiteConversions` y `conversionValueInLocalCurrency`.
- **Acceso:**
  - Por OAuth con el id y el secreto de la app del usuario (LinkedIn exige el secreto para canjear el código), con la dirección de vuelta fija `http://localhost:53135/linkedin`, que hay que registrar en la app. También se puede pegar un token generado en el portal.
  - Los tokens duran 60 días y las apps normales no reciben token de actualización: la app avisa una semana antes de que caduque y pide reconectar.
  - El token y el secreto se guardan en la base de datos cifrada.
- **Sincronización:**
  - Las cuentas descubiertas se crean sin activar (`li_<id>`); la cuenta de pruebas de LinkedIn se omite.
  - Al activar una cuenta se descarga el último año; después, cada tres horas mientras la app está abierta, desde siete días antes del último dato (LinkedIn corrige conversiones atrasadas).
  - Ante un 401 (token caducado) o un 429 se para y se muestra el error en la cuenta.
- **Pruebas:** sin cuenta de LinkedIn en este entorno, se prueba contra una API simulada con las mismas URL, cabeceras, paginación y sintaxis Rest.li, en tests unitarios y de interfaz.

### D-080 · X por CSV, y LinkedIn también por CSV

- **X:** la API de X es de pago por uso (no hay nivel gratuito con lectura de anuncios), así que se descarta por la regla de cero costes. X entra con los CSV que exporta X Ads.
- **LinkedIn sin aprobación:** los CSV de Campaign Manager sirven igual mientras LinkedIn no aprueba la API o si el usuario no quiere pedirla.
- **Importación:**
  - Lector de CSV propio: detecta el separador (`,`, `;` o tabulador), comillas, BOM y el preámbulo de LinkedIn (la cabecera se busca entre las primeras filas).
  - Propone el mapeo por sinónimos de las cabeceras en español e inglés, y deduce el formato de fecha y el separador decimal de los datos. El usuario lo puede corregir y se recuerda por plataforma y cabeceras para la próxima vez.
  - Las filas de totales y las que no tienen fecha se descartan y se cuentan.
  - Reimportar un periodo sustituye esos días (por cuenta y campaña), no los duplica.
- **Mismas tablas que Meta:** las métricas van a `ad_insights_daily` (niveles cuenta y campaña) y `ad_actions`, con la plataforma en `ad_accounts.platform`. Así Análisis, Inicio, Facturación, Informes y alertas las incluyen sin cambios, y los filtros por cuenta y cliente funcionan igual. Las conversiones se guardan como compras (cuentan en ROAS y CPA) u «otras conversiones», a elección del usuario.
- **Moneda:** cada cuenta tiene la suya. Los tipos del BCE se descargan también tras importar o sincronizar LinkedIn, aunque Meta no esté conectado.

## Fase 12 · Personalización avanzada

### D-081 · Temas propios: los mismos tokens, guardados en la bóveda

- Un tema propio tiene la misma forma que los predefinidos (18 tokens de color y los colores de las etiquetas). Se valida con el mismo esquema, que solo admite `#rrggbb` o `rgba(…)`, así que en las variables CSS no puede entrar nada que no sea un color.
- Los temas se guardan en la base de datos cifrada (`appearance.themes`) y viajan con la sincronización. Como mucho hay 30. No pueden reutilizar el id de un tema predefinido.
- Si se borra el tema en uso, se vuelve al oscuro.
- El editor parte de un tema existente y aplica los cambios al momento a toda la app. Al cancelar se vuelve al tema guardado.
- **Contraste:** se calcula con la fórmula WCAG 2.x, componiendo la opacidad sobre el fondo, para 19 parejas de texto y fondo (texto, secundario, tenue, acento, botón, estados y etiquetas). Las que no llegan a 4,5:1 se avisan sin impedir guardar: es la app del usuario. Así se cumple la regla de no usar un amarillo de marca como texto sobre blanco (SPEC §8).
- Se aplica con la CSSOM (`style.setProperty`), compatible con la CSP sin `unsafe-inline` (D-017).

### D-082 · Inicio configurable reutilizando los widgets de Análisis

- El diseño de Inicio es una lista ordenada de elementos guardada en la bóveda (`home.layout`). Cada elemento es una tarjeta de serie o un widget de Análisis con la misma definición que en los dashboards (D-068).
- Quitar una tarjeta solo la oculta; se vuelve a añadir desde «Personalizar». «Restablecer Inicio» borra el ajuste y vuelve al diseño de serie.
- Los widgets de Inicio miran todas las cuentas activadas. Para un cliente concreto están sus dashboards en Análisis.

### D-083 · Plantillas de brief definitivas

- La estructura sigue abierta, porque el usuario aún no ha fijado la suya. Una plantilla puede llevar:
  - fecha de entrega a N días;
  - hasta 30 tareas, cada una con su fecha límite relativa.
- Crear desde plantilla se hace en el proceso principal. Crea el brief y sus tareas enlazadas al brief.
  - El cliente no se copia a las tareas: en ese momento el brief aún no tiene cliente, porque las relaciones se enlazan después.
- Guardar un brief como plantilla convierte cada título (H1-H3) de su contenido en una sección:
  - el párrafo en cursiva de debajo pasa a ser la indicación;
  - si debajo hay una lista, la sección es de tipo «Lista».
- Las plantillas guardadas antes de esta fase siguen siendo válidas: los campos nuevos tienen valor por defecto.

### D-084 · Colecciones personalizadas sobre el mismo motor

- **Sin migración:** el motor ya guardaba registros, campos, vistas y enlaces con una columna `entity` de texto. Una colección solo añade su definición al ajuste `data.collections`: nombre, singular, género, letra e id `col-<nombre>`. La validación de entidades del proceso principal pasa a aceptar las de sistema y las colecciones.
- Al crearla se siembra igual que una entidad de sistema: campo de título «Nombre» (obligatorio), «Notas» y la vista «Todos». El resto lo añade el usuario en Ajustes → Campos, incluidas relaciones con clientes u otras entidades (con su campo inverso).
- **Borrado seguro:**
  - Una colección solo se borra vacía (sus registros van antes a la papelera) y cuando ningún campo de otra entidad la enlaza.
  - Al borrarla desaparecen sus campos, sus vistas y lo que tenga en la papelera, con confirmación. También se vacía la pila de deshacer, cuyas acciones podrían referirse a ella.
  - Como no se pierde ningún registro activo, no hace falta copia de seguridad.
- Como mucho hay 50 colecciones. La barra lateral las muestra en un grupo propio («04 colecciones»), y la búsqueda global y la paleta de comandos las incluyen.

## Arreglos tras la v0.13.0

### D-085 · Meta en cuentas grandes: primero las métricas, límites de desarrollo y progreso

- **Fallo:** con una cuenta grande solo llegaban la estructura y los presupuestos, sin métricas. La app pedía las creatividades nuevas una a una **antes** de las métricas. La documentación oficial («Rate Limiting» de la Marketing API) da al acceso de desarrollo, que es el de una app sin App Review, una puntuación máxima de 60 cada 300 s, a 1 punto por lectura, con 300 s de bloqueo al llegar al tope. Con cientos de creatividades se llegaba al límite, se agotaban los reintentos y la cuenta fallaba antes de pedir Insights.
- **Orden nuevo:**
  1. Estructura: campañas, conjuntos y anuncios.
  2. Métricas por cuenta, campaña, conjunto y anuncio, cada nivel de los días más recientes a los más antiguos.
  3. Desgloses.
  4. Creatividades, miniaturas y actividad.
- **Creatividades:** con más de 15 nuevas se leen por páginas de 100 del listado `GET /act_{id}/adcreatives`, que la documentación da como forma de lectura, con `thumbnail_width` y `thumbnail_height`. Si quedan, se piden de una en una con un tope de 15 por sincronización. Si Meta limita, se espera como mucho una vez y el resto queda para la próxima sincronización: las creatividades nunca hacen fallar la cuenta.
- **Límites:** ante un error de límite se espera lo que indica Meta en `estimated_time_to_regain_access`, o una espera exponencial de hasta 5 minutos, hasta 12 veces, en vez de rendirse a la quinta. La espera se ve en la interfaz.
- **Demasiados datos:** el error «Please reduce the amount of data you're asking for» ya no se reintenta igual. El trozo se parte por la mitad hasta llegar a un día y, si ni así, se pide como informe asíncrono.
- **Fallos parciales:** si un nivel o un desglose falla, se sigue con los demás y ese trozo pasa a la cola del histórico, que lo reintenta como informe asíncrono. La cuenta muestra un aviso («Faltan métricas por anuncio de algunos días…») hasta la siguiente sincronización.
- **Progreso:** se calculan los pasos de la sincronización (estructura, cada nivel y trozo de días, cada desglose, creatividades y actividad) y los del histórico. La barra de Campañas muestra:
  - el paso en curso;
  - los pasos hechos y totales;
  - el tiempo restante, estimado con el ritmo real, esperas incluidas;
  - la cuenta atrás si Meta ha pedido esperar.
  
  La barra de estado muestra el porcentaje.

### D-086 · LinkedIn, integración opcional desactivada de serie

- Petición del usuario: LinkedIn sobra en el día a día. Pasa a ser una integración opcional en Ajustes → Integraciones opcionales, **desactivada de serie** (`linkedin.enabled`).
- Desactivada, la sección se llama «X Ads»: solo importa CSV de X y no tiene pestaña de API. LinkedIn no se sincroniza ni se puede conectar. Los datos y la conexión que ya hubiera se conservan, y al reactivarla vuelve todo.

### D-087 · Sección Perfil antes de Inicio

- Petición del usuario: lo propio va en una sección **Perfil**, la primera de la barra lateral, y no en Ajustes. Tiene dos pestañas:
  - **Datos:** los datos personales, fiscales y de empresa, la moneda y la zona horaria.
  - **Cuentas conectadas:** el estado de Meta, la sincronización y copias, X y LinkedIn, con un botón a donde se gestiona cada uno. También la conexión de Gmail y las integraciones opcionales.
- Ajustes se queda con lo que es de la app y de la bóveda: apariencia, colecciones, campos, papelera, sincronización, seguridad y bóveda.

### D-088 · Los ajustes de cada sección, dentro de la sección

- Petición del usuario: los campos no deben estar todos en Ajustes, sino en cada sección. Cada sección del motor de datos (Notas, Clientes, Tareas, Briefs, las colecciones…) tiene un botón **⚙ Ajustes** junto a «+ Nuevo…» que abre sus ajustes:
  - **Campos:** qué datos se guardan de cada registro, con su tipo, si son de serie y si están ocultos. Se añaden, editan, ordenan, eliminan y restauran.
  - **Plantillas:** solo en Briefs (D-083).
  - **Colección:** solo en las colecciones; nombre, singular, género y letra.
- Ajustes conserva lo general. Las colecciones se siguen creando y borrando en Ajustes → Colecciones.
- La clave interna de cada campo deja de mostrarse: no le dice nada al usuario.

### D-089 · Temas: importar, exportar, crear con IA, fondo, esquinas e iconos

- **Estructura ampliada.** Los temas guardados antes siguen valiendo, porque todo lo nuevo tiene valor por defecto:
  - `radius`: esquinas, de 0 a 24 px. Se aplica a botones, campos, tarjetas, ventanas, menús y etiquetas.
  - `background`: imagen o vídeo con ajuste, velo y desenfoque.
  - `icons`: icono de cada sección de la barra lateral, de 1 o 2 caracteres. Se valida para que no entren marcas ni caracteres de control.
  - La fase de diseño puede añadir más tokens (tipografías, sombras…) con el mismo método.
- **Fondo:**
  - El archivo se elige con el diálogo del sistema y se guarda cifrado en la bóveda, como los adjuntos. Se ve por `vault://`, ya permitido en la CSP para imágenes y vídeo.
  - El vídeo va sin sonido y en bucle.
  - Un velo del color de fondo encima mantiene el texto legible.
  - La limpieza de archivos huérfanos no borra los fondos de los temas.
- **Exportar** guarda un JSON (`formato: crm-mellow-tema`) donde elige el usuario. No incluye el id ni el fondo, que es un archivo de esta bóveda.
- **Importar** acepta ese archivo o el JSON pegado. Admite el objeto del tema solo y el bloque de código con el que suelen responder las IA. Se valida con el mismo esquema y explica qué campo falla.
- **Crear con IA:** no hay IA dentro de la app, porque costaría dinero (regla de cero costes). La app copia unas instrucciones para cualquier chat de IA: la descripción del usuario, la estructura con el tema actual de ejemplo y las reglas de contraste. El usuario pega la respuesta en Importar.

### D-090 · Interfaz en inglés, sin dependencias

- Petición del usuario: poder cambiar a inglés desde la pantalla de contraseña, con formatos ingleses. Cambia la regla «toda la interfaz en español» de CLAUDE.md, con la aprobación expresa del usuario, que eligió «toda la app» y «formato inglés».
- **Sin biblioteca de traducciones:** un `t()` propio de unas líneas (`src/shared/i18n`). El texto en español es la clave del diccionario inglés, así que el español sigue siendo el texto de origen y los tests en español no cambian. Hay variables `{x}`, plurales con `tn()` y contexto con `tc()` para palabras con dos sentidos («Beneficio»: *benefit* o *profit*).
- **Datos de serie y datos del usuario:** el proceso principal traduce al leerlos los nombres de entidades, campos, opciones y vistas. Lo que el usuario escribió no está en el diccionario y no cambia. Si se guarda un texto de serie tal y como se vio traducido, en la bóveda se queda el original en español.
- **Formatos:** `en-GB` (1,234.56, dd/mm/aaaa, semana desde el lunes). Los números que escribe el usuario se leen según el idioma.
- **Dónde se guarda:** en la configuración mínima de fuera de la bóveda, junto a la ruta de la última bóveda. Hace falta antes de desbloquear y no es un dato del usuario. Al cambiar de idioma la ventana se recarga y vuelve a la misma sección. El proceso principal usa el idioma para sus mensajes y para el `--lang` de Chromium.
- **Cobertura:** un test recorre `src` y falla si un texto pasado a `t()`/`tn()`/`tc()` no tiene traducción o usa `${}`, que debe ir como variable. Ahora hay unos 1.800 textos traducidos. Las fórmulas siguen con sus funciones en español (SI, Y, O…), porque son la sintaxis de los datos.

### D-091 · Se quitan X y LinkedIn

- **Qué:** fuera la sección «LinkedIn y X», la conexión con la API de LinkedIn, la importación de CSV de X Ads y Campaign Manager, sus canales IPC, sus textos y sus tests. La app trabaja solo con Meta. El campo «LinkedIn» de los contactos (la URL de su perfil) se queda: no tiene que ver con la publicidad.
- **Por qué:** el usuario no las usa y ocupaban sitio en la barra lateral, en Perfil y en Ajustes.
- **Datos:** la migración `0007_quitar_x_linkedin` borra las cuentas de otras plataformas (`platform <> 'meta'`), sus métricas, objetos, acciones, desgloses y trabajos pendientes, y los ajustes `linkedin.*` y `platforms.mappings`, donde estaba el token de LinkedIn. Como toda migración sobre una bóveda con datos, antes se hace una copia de seguridad automática, así que se puede recuperar. No cambia el esquema: la columna `platform` de `ad_accounts` se queda por si algún día vuelve otra plataforma.

### D-092 · Meta: «Service temporarily unavailable» y un histórico con menos trozos

- **Qué pasaba:** en cuentas grandes, Meta respondía a veces «Service temporarily unavailable» (código 2) al pedir métricas por anuncio. Tras los reintentos, ese trozo quedaba para segundo plano y la cuenta mostraba el aviso «Faltan métricas por anuncio…». El histórico iba en trozos de un mes por nivel: 123 trozos en una cuenta de unos 31 meses.
- **Ahora:** si un error transitorio sigue después de los reintentos (códigos 1 y 2, o un 5xx), el trozo se pide en la misma sincronización como informe asíncrono, que es como Meta recomienda hacer las consultas pesadas. Solo cuando Meta dice que son demasiados datos se parte el rango, como antes. Si ni el informe asíncrono funciona, se sigue como hasta ahora: el trozo va a segundo plano y queda el aviso.
- **Histórico:** trozos de 12 meses por cuenta, 3 por campaña y por conjunto, y 1 por anuncio, que es donde hay más filas. Una cuenta de 31 meses pasa de 124 trozos a unos 56. Antes de preguntar si un informe ha terminado se espera unos segundos, porque nunca está listo al instante: es una consulta menos por trozo. Con el acceso de desarrollo (60 puntos cada 5 minutos) un histórico grande sigue tardando, pero avanza sin fallar.

### D-093 · Más formatos de imagen, barras de desplazamiento del tema y páginas a todo el ancho

- **Formatos:** Chromium ya lee BMP, ICO y SVG; solo faltaba aceptarlos. El SVG se dibuja como imagen, así que sus scripts no se ejecutan. TIFF se lee en la interfaz con `utif2` (MIT, JavaScript puro, sin `eval`). HEIC/HEIF, las fotos del iPhone, se leen con `heic-decode` (ISC) y `libheif-js` (LGPL-3.0, libheif compilado a WebAssembly). Va en un hilo del proceso principal (`worker_threads`) por dos motivos: no bloquear la app mientras decodifica y no tener que abrir la CSP de la interfaz a `wasm-unsafe-eval`. La interfaz manda los bytes (máximo 100 MB) y recibe los píxeles. Las fotos HEIC se guardan como JPEG cuando el formato es «El mismo». La licencia de libheif va con las demás en `licencias/`, y la autoprueba comprueba que el lector carga en la app instalada.
- **Barras de desplazamiento:** finas, redondeadas y con los colores del tema (`--line-strong`, y el acento al arrastrar), en lugar de las del sistema.
- **Ancho:** las páginas ya no se quedan en 1.200 o 1.400 px. En pantalla completa o en monitores grandes ocupan toda la ventana, y solo los párrafos largos se limitan a 120 caracteres para que se lean bien.

### D-094 · Iconos SVG en la barra lateral

- **Qué:** las letras de las secciones pasan a iconos SVG de Lucide (`lucide-react`, ISC). Cada sección trae uno con sentido: personas para Clientes, megáfono para Campañas, recibo con euro para Facturas… Las colecciones usan «capas».
- **Dónde se eligen:** en Ajustes → Iconos de las secciones, con un buscador sobre un catálogo cerrado de unos 140 iconos (`src/renderer/src/ui/section-icons.tsx`). Solo se importan esos, así que el resto de Lucide no entra en la app. La elección se guarda en la bóveda dentro de la apariencia (`appearance.icons`). `settings:setAppearance` acepta ahora cambios parciales, así que cambiar el tema no borra los iconos.
- **Color:** va en el tema, con dos colores nuevos y opcionales: `icon` (los iconos) e `iconActive` (el de la sección abierta y al pasar el ratón). Los temas sin ellos usan el texto tenue y el acento.
- **Sustituye** a los iconos de 1 o 2 caracteres por tema de D-089. Al importar un tema que los traiga, se ignoran.

### D-095 · Perfil como la página de un usuario de GitHub

- **Primera vez:** si el perfil no está configurado (sin nombre y sin `setupDone`), la pestaña Perfil es un asistente con el mismo formulario y «Saltar por ahora». Al guardar o saltar, `setupDone` pasa a verdadero. Los perfiles de versiones anteriores con nombre cuentan como configurados.
- **Vista:** a la izquierda, la tarjeta con foto, nombre, cargo y empresa, bio, ubicación, email, web y redes. A la derecha, cifras clave, clientes destacados y mapa de actividad. Las cifras reutilizan lo que ya calculan Inicio (clientes), Análisis (gasto y ROAS del mes) y Facturación (facturado en el año), así que no hay consultas nuevas.
- **Redes:** se guarda lo que escribe el usuario, el enlace completo o el usuario. `socialUrl()` arma el enlace con la URL de cada red. Solo acepta `http(s)`; un usuario con espacios o un `javascript:` no pasa la validación. Los logos son de Simple Icons (CC0). LinkedIn no está en Simple Icons, así que se dibuja un «in» propio.
- **Clientes destacados:** hasta 6 ids en el perfil, en el orden elegido. Cada tarjeta muestra la etapa y la inversión del mes.
- **Actividad:** `profile:activity` cuenta por día, en la zona horaria del perfil, las entradas del historial de cambios (`history`) del último año. Son las «contribuciones»: crear, editar o borrar registros. Los niveles de color van de 0 a 4 respecto al día con más cambios.

### D-096 · Animaciones ASCII en la pantalla de contraseña

- **Qué:** tres animaciones a la derecha de la pantalla de contraseña, dibujadas con caracteres (` .:-=+*#%@`) en un canvas con el color de acento:
  - **Gravedad:** la de yellowmellow.cc. Una nube de 26.000 puntos que pasa de planeta a pozo de gravedad, agujero de gusano y disco de acreción, girando en los tres ejes, con luz y profundidad.
  - **El ojo:** el iris del logo, con anillos que giran, una pupila que se dilata al teclear, parpadeo y temblor al fallar.
  - **Cerradura:** la rueda de una caja fuerte, que gira con cada tecla y se sacude al fallar.
  - En Ajustes → Apariencia también se puede elegir «Una distinta cada vez» o «Ninguna».
- **Dónde se guarda:** en la configuración mínima de fuera de la bóveda, como el idioma. Hace falta antes de desbloquear y no es un dato del usuario.
- **Coste:** 30 fotogramas por segundo como máximo. Se para con la ventana oculta y, si el sistema pide menos movimiento, se queda en un fotograma fijo. Sin dependencias. Las escenas son funciones puras (`ascii-scenes.ts`) que rellenan un búfer de brillo.

### D-097 · Tema «Mellow» de serie, al estilo de Hyprland, con el estilo configurable

- **Por qué:** al usuario la interfaz le parecía saturada y de estilo antiguo. Pidió un tema principal ambientado en los escritorios «aesthetic» de Hyprland (HyDE, sh1zicus), con el estilo de antes disponible en Ajustes.
- **Mellow** (nuevo, de serie):
  - Colores: oscuro casi negro, con el ámbar y el naranja del logo. Pasa AA.
  - Paneles flotantes separados por huecos de 10 px, esquinas de 10 px (14 px en los paneles).
  - Borde de 2 px en degradado ámbar→naranja en el panel activo, como la ventana con foco en Hyprland.
  - Barra lateral con elementos en píldora; barra inferior con módulos en píldora, como Waybar.
  - Títulos sin mayúsculas, sin transparencia y con animaciones suaves.
  - Los temas de antes se llaman ahora «Clásico oscuro» y «Clásico claro». Quien ya los tenía elegidos los conserva; las bóvedas sin elección pasan a Mellow.
- **Estilo dentro del tema** (`style`, editable en el editor de temas): disposición (clásica o flotante), huecos, grosor del borde activo, degradado, transparencia, opacidad de paneles, desenfoque, animaciones (ninguna, suaves, marcadas) y títulos (normales o en mayúsculas). Se aplica con atributos en `<html>` y variables CSS (`styles/hypr.css`). Los temas guardados antes reciben el estilo clásico, así que no cambian.
- **Transparencia:**
  - **cristal:** fondo dentro de la app (el del tema o un degradado con sus colores) y paneles con `backdrop-filter`. Igual en Windows y Linux.
  - **ventana:** ventana transparente. En Linux con `transparent: true` (el desenfoque lo pone el compositor; en Hyprland con una regla «blur»). En Windows 11 con el material acrílico.
  - Como se decide al crear la ventana, se guarda en la configuración mínima de fuera de la bóveda (`windowTransparent`) y se aplica al reabrir la app. Por defecto no hay transparencia, como pidió el usuario.
- **Animaciones:**
  - Las páginas entran con un leve desplazamiento; los diálogos, la paleta y el fondo oscuro aparecen con una transición.
  - Al abrir la bóveda, los paneles entran como ventanas, solo esa vez (`data-intro`).
  - Se respeta «reducir movimiento» del sistema.

### D-098 · Plantillas de correo sin enviar desde la app

- **Qué:** plantillas de asunto y texto con variables (`{nombre}`, `{cliente}`, `{mi_nombre}`, `{empresa}`, `{fecha}`, `{mes}`). Se gestionan en Ajustes → Plantillas de correo. La ficha de un cliente o contacto tiene «Escribir correo…»: elige plantilla, rellena las variables y los destinatarios (los emails del registro y, en un cliente, los de sus contactos), y deja editarlo antes de abrirlo.
- **Cómo sale:** se abre en la ventana de redactar de Gmail en el navegador (`mail.google.com/mail/?view=cm…`) o en el programa de correo del equipo (`mailto:`), o se copia. La app no envía nada, así que Gmail sigue en solo lectura (`gmail.readonly`) sin pedir más permisos. Funciona aunque Gmail no esté conectado.
- **Datos:** en la bóveda (ajuste `mail.templates`, hasta 50). Sin guardar, se ven tres de serie en el idioma de la app: seguimiento de propuesta, informe mensual y recordatorio de factura.

### D-099 · Registro de horas con cronómetro y rentabilidad por cliente

- **Qué:** una entidad nueva del motor de datos, **Horas** (`hora`), en el grupo Negocio, con descripción, cliente, fecha, horas, facturable y notas. Los clientes ganan el campo inverso «Horas» (siembra 5), así que la ficha del cliente lista sus horas. Como toda entidad del motor, admite campos propios, vistas, filtros, exportación y papelera.
- **Cronómetro:** en la barra inferior. Se arranca con una descripción y, si se quiere, un cliente. Al pararlo se crea el registro con las horas transcurridas (dos decimales, mínimo 0,01) y la fecha de hoy; también se puede descartar. Solo hay uno a la vez. Se guarda en la bóveda (ajuste `timer.running`), así que sigue contando aunque se cierre la app o se bloquee la bóveda.
- **Rentabilidad:** Facturación suma las horas del periodo por cliente y muestra lo facturado por hora (facturado ÷ horas).
- **0.14.1, más detalle (a petición del usuario):**
  - Celdas más pequeñas (9 px), una rampa de 18 caracteres y tres intensidades del color para dar profundidad. La gravedad pasa a 70.000 puntos.
  - El ojo es solo el iris, como el logo: sin párpado ni parpadeo. Tiene borde oscuro, banda naranja, fibras radiales con criptas, collarete en zigzag, aro rojo, pupila que respira (se dilata al teclear y se cierra al fallar) y el reflejo de luz.
  - La cerradura lleva 100 marcas con números cada 10, borde moleteado, aro de agarre, pomo con tornillos y la flecha de referencia. Las escenas pueden fijar caracteres concretos (`glyphs`) para los números.

### D-100 · Instaladores directos a Releases, sin depender del almacenamiento de artefactos

- **Qué pasó:** con muchas ejecuciones en un día se llenó la cuota gratuita de almacenamiento de artefactos de GitHub Actions. Cada ejecución subía unos 400 MB de instaladores, guardados 5 días. Los instaladores se generaban bien, pero fallaba el paso de subirlos, y con él la prueba en Arch y la publicación, que los descargaban de ahí.
- **Ahora:**
  - En `main`, si la versión es nueva, un trabajo crea la versión en Releases como borrador. Cada instalador se sube directamente a ella; el almacenamiento de Releases no cuenta para esa cuota.
  - El último trabajo calcula las sumas SHA-256, pone las notas y la publica. Si algo falla, el borrador se reutiliza en la siguiente ejecución.
  - La prueba en Arch Linux pasa a un contenedor dentro del mismo trabajo de Linux: script de instalación, paquete pacman, autoprueba, AppImage y desinstalar. Ya no necesita artefactos.
  - En Actions solo se guarda una copia al lanzar el CI a mano, durante un día y sin hacer fallar la ejecución si no cabe. Lo mismo para el informe de Playwright.

### D-101 · App de Android con el mismo motor y la misma interfaz (fase 13)

- **Qué:** app para GrapheneOS (y cualquier Android 10 o posterior, arm64) con casi todo lo del escritorio: clientes, contactos, tareas, briefs, notas, horas, Meta, análisis, facturación, Gmail, plantillas de correo y ajustes. Se quedan fuera, de momento, las herramientas de vídeo y PDF (FFmpeg, pdf.js) y la generación de informes PDF (necesitan Chromium de escritorio).
- **Cómo (reutilizar en lugar de reescribir):**
  - El proceso principal ya no importa Electron salvo en su arranque: diálogos, portapapeles y enlaces pasan por una capa de plataforma (`src/main/platform.ts`), y el montaje de servicios y canales es común (`src/main/backend.ts`).
  - En Android ese mismo motor corre en Node dentro de la app con **nodejs-mobile 18.20.4** (MIT; el paquete de npm `nodejs-mobile-react-native` trae `libnode.so` y las cabeceras, y npm comprueba su huella). Se compila en un solo archivo para Node 18 (`vite.mobile.config.ts`).
  - SQLite cifrado: **better-sqlite3-multiple-ciphers 11.10.0** (la última que admite Node 18), compilado para Android con el NDK y `nodejs-mobile-gyp`. Mismo cifrado SQLCipher 4 que en escritorio: un test cruzado abre en cada versión la base escrita por la otra. El módulo va entre las librerías nativas del APK (la única carpeta desde la que Android deja cargar código nativo), se enlaza con `libnode.so` (en Android un módulo cargado con `dlopen` no ve los símbolos de V8 si no declara la librería que los trae) y se carga con `process.dlopen`.
  - La interfaz es la misma, en una WebView. Habla con el motor por un **servidor local** (`src/mobile/server.ts`) que solo escucha en 127.0.0.1 y solo atiende a quien trae la cookie con el secreto de la sesión (32 bytes aleatorios que genera la app en cada arranque y pone en la WebView antes de cargarla). También comprueba el nombre de host (contra el «DNS rebinding») y el origen. Otras apps del móvil pueden llegar al puerto, pero no tienen el secreto. Las llamadas son las mismas del IPC, validadas con zod; los bytes viajan en base64 (`src/shared/wire.ts`) y los eventos por Server-Sent Events.
  - El lado nativo (Java, sin dependencias) solo arranca Node, muestra la WebView y atiende lo que Node no puede hacer: guardar un archivo donde elija el usuario, el portapapeles (lo secreto, marcado como sensible y borrado al minuto) y abrir enlaces https/mailto en el navegador.
- **Seguridad en Android:** sin capturas ni miniatura en «Recientes» (`FLAG_SECURE`); sin copias de Android ni traspaso a otro móvil (los datos viajan con la sincronización de la app); sin métricas de la WebView ni Navegación segura; solo HTTPS salvo 127.0.0.1; un único permiso (Internet). Se bloquea al apagar la pantalla (como al bloquear la sesión en escritorio) y por inactividad; al pasar a segundo plano se sube lo pendiente.
- **Datos:** la bóveda del móvil vive en la carpeta privada de la app. Se trae de Google Drive con «Traer desde Google Drive» (también sirve en un ordenador nuevo): con el mismo cliente de Google, se busca la bóveda (`CRM Mellow · <id>`; con `drive.file` la app ve lo que creó desde cualquier equipo), se bajan `crm.db` y `vault.json` y se desbloquea con la contraseña de siempre. A partir de ahí sincroniza como un ordenador más. En el móvil los archivos de más de 25 MB (vídeos) no se bajan solos; se ven sus miniaturas. Google entra por el navegador del sistema y vuelve a la dirección local de la app, igual que en escritorio.
- **Interfaz en pantalla estrecha (760 px o menos, también en escritorio):** barra superior (menú, sección, cronómetro, buscar y bloquear), menú lateral que se abre encima, barra inferior con Inicio, Clientes, Tareas, Campañas y «Más», fichas a pantalla completa, diálogos como hojas inferiores y zonas táctiles de 44 px. El botón «atrás» cierra lo que esté abierto, después vuelve a Inicio y, si no queda nada, deja la app en segundo plano.
- **Node de Android sin ICU:** el `libnode.so` de nodejs-mobile para Android se compila sin ICU. No hay `Intl`, `normalize()` devuelve el texto tal cual, `localeCompare` no atiende al idioma y una expresión regular con `\p{L}` es un error de sintaxis que impide cargar el motor. Por eso:
  - el código compartido no usa propiedades Unicode en expresiones regulares (`isLetter`, `isDigit` y `words` en `src/shared/data/text.ts`);
  - el motor móvil carga, antes que nada, `src/mobile/intl.ts`, que completa lo que falte con JavaScript: FormatJS (MIT) para `Intl.NumberFormat`, `Intl.DateTimeFormat` con todas las zonas horarias, `PluralRules` y `Locale`, con datos de es, en y en-GB; `unorm` (MIT) para `normalize`; y un `Intl.Collator` propio (sin tildes, ñ entre n y o, números en orden natural) que también usa `localeCompare`. Con un Node normal cada pieza ve que no falta nada y no se instala;
  - la autoprueba comprueba fechas en Madrid y Nueva York, números, orden y búsqueda sin tildes, y los tests de la interfaz móvil arrancan el motor quitando `Intl` (como en Android).
- **Salir de Node cierra la app:** `process.exit` y los errores sin capturar terminan el proceso entero de Android. En el móvil se apuntan en `datos/arranque.txt` y `datos/errores-motor.txt` (el CI los vuelca), y `process.exit` no hace nada.
- **Pruebas:** los tests de la interfaz móvil corren en Chromium con pantalla de Pixel 7 contra el mismo servidor local (`npm run test:e2e:movil`). En el CI, el APK x86_64 se instala en el emulador de Android, se arranca con la autoprueba del motor (crear bóveda, bloquear, desbloquear, datos) y se comprueba que la interfaz carga y se conecta. Antes de instalar, la prueba espera a que el emulador responda de verdad y reintenta la instalación: justo tras arrancar (o tras `adb root`) puede salir un momento como «offline», y eso tumbó la publicación de la 0.15.1.
- **Firma y publicación:** el CI genera un APK por arquitectura; en Releases se publica el de arm64. Se firma con una clave que solo existe como secreto del repositorio (`ANDROID_KEYSTORE_B64` y sus contraseñas); sin ella el APK no se publica, porque cada clave de prueba sería distinta y Android no dejaría actualizar. Versión de Android: `versionCode = mayor·10000 + menor·100 + parche`.
- **Riesgos aceptados:** Node 18 ya no recibe parches oficiales, pero solo habla con Meta y Google por HTTPS y con la propia app; la WebView (Chromium del sistema, actualizada por GrapheneOS) es la que interpreta contenido. Se cambiará cuando nodejs-mobile publique una versión mayor. Sin emulador en la máquina de desarrollo: la app real solo se prueba en el CI y en el móvil del usuario.

### D-102 · Hold rate estándar de 15 s y cuestiones abiertas cerradas

- **Qué:** el hold rate por defecto pasa a ser el estándar del sector: `thruplays / reproducciones_3s * 100`, de quienes ven 3 s, cuántos llegan a 15 s (ThruPlays son las reproducciones de al menos 15 s, o completas si el vídeo es más corto). Antes era ThruPlays / impresiones.
- **Por qué:** lo pidió el usuario («hold rate standard 15s»). Junto con el hook rate (reproducciones de 3 s / impresiones) separa las dos preguntas: si el inicio engancha y si el vídeo retiene.
- **Datos existentes:** quien tenía guardada la fórmula de antes sin cambiarla pasa al estándar al leer los ajustes; una fórmula propia distinta se respeta. No hay migración de la base de datos.
- **Otras cuestiones abiertas (SPEC §10):** la lista de monedas actual queda como definitiva; los briefs siguen con las plantillas de serie; la convención de nombres de anuncios es opcional (por defecto se vincula por el código de la creatividad).

### D-103 · Clic en un anuncio: su vista previa de Meta

- **Qué:** el nombre de cada anuncio (en la tabla de Campañas al nivel de anuncio y en los anuncios vinculados de una creatividad) es un enlace a su vista previa pública de Meta, que se abre en el navegador del sistema. Ahí se ve el anuncio como lo ve la gente: imagen o vídeo, texto y botón.
- **Cómo:** se pide a Meta el campo `preview_shareable_link` del anuncio (objeto Ad, Marketing API v25, de solo lectura; comprobado en la referencia oficial) junto con el resto de la estructura. Se guarda en el JSON del anuncio que ya existía, así que no hay migración. Solo se enlaza si es `https`.
- **Datos existentes:** los anuncios ya guardados reciben el enlace en la siguiente sincronización con Meta; hasta entonces el nombre se ve sin enlace.

### D-104 · Objetivos por cliente y colores de verde a rojo en Campañas (fase 14)

- **Qué:** campos nuevos en la ficha del cliente (siembra incremental, versión 6): CPA objetivo, en qué se mide (compras o resultados), ROAS objetivo, ROAS de equilibrio y presupuesto publicitario mensual. En Campañas, la casilla «Colores según el objetivo» (se guarda en los ajustes de la tabla) colorea cada fila con los colores del tema: verde si cumple el objetivo (más intenso cuanto mejor) y de amarillo a rojo según lo que se pasa, rojo del todo a 1,5 veces el objetivo. Una leyenda explica los colores.
- **Por qué:** lo pidió el usuario («que se vea qué anuncios tienen el target CPA de la compañía»). Se mira el CPA y, si el cliente no tiene, el ROAS.
- **Cómo:** el motor añade a la tabla el objetivo del cliente de la cuenta, ya en la moneda de la tabla (con el tipo del BCE del último día si el campo está en otra moneda); si faltan tipos de cambio no se colorea. La cuenta de cada fila es una función compartida (`targetRatio`): sin compras, la fila está fuera de objetivo si ya ha gastado un CPA entero; si no, aún no se juzga.
- **Lista de arranque:** el campo de tipo lista admite una plantilla; un cliente nuevo empieza con la lista de arranque (accesos, píxel, API de conversiones, dominio, eventos, catálogo, páginas, pago y objetivos) y los que ya existían tienen el botón «Usar la plantilla». No se incluye la «medición de eventos agregados», que Meta retiró en 2025.

### D-105 · Ritmo de gasto del mes

- **Qué:** tarjeta de Inicio «Ritmo de gasto del mes»: para cada cliente con presupuesto mensual, lo gastado desde el día 1 en sus cuentas de Meta (en la moneda del presupuesto), una barra con la marca de lo que tocaría llevar hoy y la proyección a fin de mes (lo gastado ÷ días transcurridos × días del mes). Bien si la proyección está a ±10 % del presupuesto; si no, «se queda corto» o «se pasa».
- **Tarjetas nuevas en un Inicio ya personalizado:** se guarda qué tarjetas conocía el usuario al personalizar; las que lleguen después se añaden al final hasta que vuelva a personalizar (si la quita, no vuelve).

### D-106 · Detector de fatiga creativa

- **Qué:** tras cada sincronización con Meta, para cada anuncio activo, los últimos 3 días completos frente a los 7 anteriores. Hay fatiga si el CTR del enlace cae un 25 % o más y, además, la frecuencia media diaria sube un 20 % o el coste por conversión un 25 % (por compra si hay compras en los dos periodos; si no, por resultado). Hacen falta al menos 1.000 impresiones recientes y 3.000 anteriores.
- **Avisos:** se guardan como avisos de alertas (misma lista, Inicio y barra lateral), con el detalle en el nombre («Posible fatiga: anuncio (CTR −40 %, frecuencia +33 %)»). Como mucho uno por anuncio cada 7 días. Activado de serie; se apaga en Análisis → Alertas.

### D-107 · Avisos del sistema

- **Qué:** avisos de Windows, Linux (Electron `Notification`) y Android (`NotificationManager`, permiso `POST_NOTIFICATIONS` que se pide la primera vez): avisos nuevos de Campañas tras sincronizar, y una vez al día las tareas para hoy o atrasadas. Solo con la app abierta y la bóveda desbloqueada (también minimizada o en segundo plano). Se apagan por separado en Análisis → Alertas.
- **Privacidad:** el sistema guarda un historial de avisos fuera de la bóveda, así que el texto solo dice cuántos hay («Tienes 2 avisos nuevos en Campañas»), nunca nombres de clientes, anuncios ni tareas. El día en que ya se avisó de las tareas se recuerda solo en memoria (no se escribe nada fuera de la bóveda).

### D-108 · Registro de tests A/B

- **Qué:** colección nueva «Tests A/B» (sección en media buying y relación con el cliente): hipótesis, qué se prueba, métrica que decide (CPA, coste por resultado, ROAS, CTR del enlace, hook rate o CPM), estado, fechas, anuncios de cada variante, ganador y conclusión. Los anuncios se eligen buscándolos en la ficha y se guardan como ids en dos campos ocultos (sin tablas nuevas ni migración).
- **Resultado:** la ficha suma con los datos de Meta lo de cada variante entre el inicio y el fin (o hoy), en la moneda de visualización, y compara la métrica elegida. Solo hay ganador si la diferencia es clara al 95 %: contraste de dos proporciones para CTR y hook rate, y de tasas de Poisson (compras, resultados o impresiones por euro) para CPA, coste por resultado, ROAS y CPM. El ganador se apunta con un botón; no se decide solo.

### D-109 · Beneficio por hora y resumen semanal

- **Beneficio por hora:** columna nueva en Facturación: (cobrado − gastos) ÷ horas registradas del periodo, en rojo si es negativo. Junto a «Facturado por hora» (D-099) da la rentabilidad real de cada cliente.
- **Resumen semanal:** en la ficha del cliente, el resumen de los últimos 7 días completos en texto plano (inversión, compras, CPA y ROAS con su cambio frente a la semana anterior y el objetivo, CTR, las campañas con más inversión y el ritmo del mes) para copiar y pegar en un correo o en WhatsApp. Se genera en el momento y no se guarda.

### D-110 · Logo «mellow_eye_crop_v2» (v0.16.2)

- Petición del usuario: el logo y todos los iconos pasan al diseño nuevo del iris (anillos naranja y rojo, fibras oscuras, collarete dentado y pupila roja), con fondo transparente.
- La imagen original, recortada y cuadrada a 1024 px, queda en `build/mellow_eye_crop_v2.png`. De ella salen el icono de escritorio (`build/icon.png`, 512 px; electron-builder hace el `.ico` de Windows y los iconos de Linux), el logo de la interfaz (`src/renderer/src/assets/logo.png`, 256 px) y el primer plano del icono adaptable de Android (`mipmap-*/ic_launcher_foreground.png`).
- En Android el ojo ocupa el 64 % del icono, dentro de la zona segura de 66 dp de 108 que ningún recorte del lanzador tapa, sobre el fondo oscuro de la app. El icono monocromo (Android 13+) usa la silueta.
- El logo de la barra lateral y de la pantalla de contraseña ya no se recorta en círculo: el borde dentado es parte del diseño.

### D-111 · Google: elegir siempre la cuenta (v0.16.3)

- Problema del usuario: al conectar Google Drive (o Gmail), el navegador entraba directamente con otra cuenta de Google ya abierta y no dejaba cambiarla.
- La petición de autorización lleva ahora `prompt=select_account consent`: Google muestra siempre el selector de cuentas y después el permiso, que hace falta para recibir el token de actualización. La documentación oficial («Using OAuth 2.0 for Web Server Applications», parámetro `prompt`) dice que es una lista separada por espacios y que `select_account` pide al usuario que elija la cuenta. Un test lo comprueba.

### D-112 · Id de cliente de Google: limpiar y comprobar antes de abrir Google (v0.16.4)

- Problema del usuario: «Error 401: invalid_client» en la página de Google, también en una pestaña de incógnito. Ese error quiere decir que Google no encuentra el id de cliente; no depende de la cuenta con la que se entra.
- `connectGoogle` quita los espacios del id y del secreto (un teclado de móvil puede meterlos al autocorregir) y, si el id no termina en `.apps.googleusercontent.com`, avisa en la app sin abrir el navegador. Así se ve al momento si se ha pegado el secreto en lugar del id o un id cortado. Vale para Drive, Gmail y «Traer desde Google Drive».
- Los campos del id y del secreto ya no se autocorrigen, no ponen mayúsculas ni pasan el corrector.

### D-113 · Repositorio público con licencia MIT (v0.16.5)

- El usuario hizo público el repositorio el 05/10/2026: en uno privado se habían agotado los 2.000 minutos gratuitos de Actions del mes (los de Windows cuentan el doble) y el CI ya no tenía máquinas. En los repositorios públicos Actions es gratis y sin ese límite. Sustituye lo de «coste cero en un repo privado» de D-013.
- Licencia **MIT** (elegida por el usuario), © yellowmellow: `LICENSE`, `license` en `package.json` y `mobile/package.json`, y una copia en `build/licencias/`, que va dentro de los instaladores junto a las de FFmpeg (GPL-3.0, programa aparte) y libheif (LGPL-3.0).
- README pensado para cualquier visitante: `README.md` en inglés y `README.es.md` en español, con lo que hace la app, privacidad y seguridad, instalación, cómo conectar Google y Meta con credenciales propias, compilar desde el código, firmar el APK en un fork y cómo contribuir. SPEC, DECISIONS y DESIGN siguen en español.
- El test de Meta que usaba el id real de la cuenta publicitaria del usuario usa ahora uno inventado (CLAUDE.md: el repositorio no contiene datos reales). El id sigue en commits antiguos; reescribir el historial se descartó porque cambia todos los hashes y un id de cuenta no da acceso sin un token.

### D-114 · Aviso de versión nueva (v0.16.5)

- Con el repositorio público ya no hace falta token para consultar Releases (D-022 lo descartó por eso). Con la bóveda desbloqueada y el ajuste activado (por defecto), el proceso principal pide `GET https://api.github.com/repos/ISawSau/CRM-MELLOW-01/releases/latest` como mucho una vez al día (documentación de la API REST de GitHub, «Get the latest release», consultada el 05/10/2026: devuelve la última versión publicada, sin borradores ni prereleases; cabeceras `Accept: application/vnd.github+json` y `X-GitHub-Api-Version: 2026-03-10`). Sin token ni datos del usuario. Un fallo de red se ignora y se reintenta en la siguiente ronda (cada 6 horas).
- Si `tag_name` es una versión x.y.z posterior a la instalada, encima de la sección abierta aparece «Hay una versión nueva…» con «Descargar» (abre la página de la versión en el navegador; solo se acepta un enlace a los Releases de este repositorio) y «Ahora no» (no vuelve a avisar de esa versión). Se apaga en Ajustes → Actualizaciones, donde también se ve la versión instalada.
- No descarga ni instala nada sola: instalar sigue siendo cosa del usuario (en Windows el instalador no está firmado y en Android hay que confirmar la instalación).
- Sin empaquetar (desarrollo y tests) no se consulta GitHub salvo con `CRM_TEST_RELEASES_URL`, para que los tests no salgan a internet. El ajuste se guarda en la bóveda (`updates.settings`).

### D-115 · Los fallos de Google se ven con su mensaje (v0.16.6)

- Problema del usuario: al traer la bóveda desde Google Drive en el móvil, la app solo decía «Ha ocurrido un error inesperado». El motor lanzaba `Error` corrientes al conectar con Google (tiempo agotado, conexión cancelada, respuesta no válida, id de cliente mal pegado, token rechazado) y el IPC, que solo deja pasar el mensaje de los `AppError`, los convertía en ese aviso genérico.
- Código nuevo `GOOGLE_ERROR` («No se ha podido conectar con Google»). `google-auth.ts` lanza `AppError` con el mensaje concreto, y «Traer desde Google Drive» y «Conectar» Google Drive envuelven cualquier otro fallo (por ejemplo de Drive) con `asGoogleError`, que conserva su mensaje. Un test lo comprueba a través de `runIpc`.
- El mensaje de tiempo agotado añade la causa más probable: si Google mostró un error en el navegador (como «invalid_client»), hay que revisar el id de cliente.

### D-116 · Red del motor en Android: causa del fallo, IPv4 primero y prueba en el emulador (v0.16.7)

- Problema del usuario: en el móvil, tras dar permiso a Google en el navegador («ya puedes cerrar esta pestaña»), la app mostraba «fetch failed». El inicio de sesión sí llegó; falla la petición HTTPS que hace después el motor (Node 18 de nodejs-mobile) para canjear el código por el token. Es la primera conexión a internet del motor del móvil que se usa de verdad, y el CI no la probaba.
- `describeNetError` añade la causa que `fetch` deja en `cause` (DNS, conexión rechazada o agotada, certificado…). Los fallos de Google la muestran, para saber qué pasa en el dispositivo.
- Al arrancar el motor del móvil: `dns.setDefaultResultOrder('ipv4first')` y `net.setDefaultAutoSelectFamily(true)` (Happy Eyeballs, Node 18.18 o posterior). Sin ellos, Node 18 se queda en una dirección IPv6 que no funciona en muchas redes móviles y no prueba la IPv4.
- La autoprueba del emulador hace una petición HTTPS real a Google y deja en el registro del CI el resultado o la causa del fallo, con la versión de OpenSSL y los certificados raíz que trae el motor. Solo avisa: no hace fallar el CI si el emulador no tiene red.

### D-117 · Canje del código de Google con reintentos: Android 15 corta la red en segundo plano (v0.16.8)

- En el emulador del CI el motor sí conecta por HTTPS con Google (D-116: respuesta 400 a la petición vacía, OpenSSL 3.0.13 y 147 certificados raíz), así que el «fetch failed» del móvil no era de DNS, IPv6 ni certificados.
- Causa: desde Android 15, para todas las apps sea cual sea su `targetSdkVersion`, una petición de red fuera de un ciclo de vida válido del proceso (la app en segundo plano) falla con `UnknownHostException` u otro error de socket (documentación oficial, «Behavior changes: all apps», Android 15). El canje del código por el token se hacía en cuanto el navegador volvía a la dirección local, con el usuario todavía en el navegador y la app en segundo plano. En el emulador la app está en primer plano y no pasa.
- Arreglo: el canje se repite cada 2 s durante 3 minutos mientras falle la red (sin respuesta de Google). En cuanto el usuario vuelve a la app, funciona. Una respuesta de Google, aunque sea un error, no se repite, porque el código solo vale una vez. Sirve igual en escritorio, donde no cambia nada si hay red. La página del navegador dice ahora «Vuelve a CRM Mellow para terminar».
- Descartado: un servicio en primer plano o WorkManager para un canje de un segundo. Añadiría permisos y una notificación persistente, y no hace falta porque el usuario vuelve a la app de todas formas.
- En la misma versión, la checklist (`ChecklistEditor`) guarda una lista local. Cada cambio parte de la última versión enviada y no de la guardada, y lo que vuelve de la base de datos solo la sustituye si no es eco de un guardado propio. Antes, al añadir dos elementos seguidos antes de que volviera el primer guardado, el segundo partía de la lista vieja y borraba el primero. Era la causa real de los fallos «intermitentes» del test de Tareas en el CI, no un problema del test.

### D-118 · Conectar con Google en Android: servicio en primer plano, trabajo con estado y dirección pegada (v0.16.9)

- Problema del usuario: con la 0.16.8, «Traer desde Google Drive» se quedaba para siempre en «Esperando a Google…» tras iniciar sesión en el navegador.
- Causa (documentación oficial de Android, «Cached apps freezer»): desde Android 14 el sistema congela las apps en segundo plano 10 s después de que dejen de verse. Al pasar al navegador para iniciar sesión, el motor (Node, dentro del proceso de la app) queda congelado: la dirección local http://127.0.0.1:puerto a la que vuelve Google no contesta y el código no llega. Según cuánto se tarde en iniciar sesión llega o no (con la 0.16.6 llegó y falló el canje por la red cortada de Android 15, D-117). Además, la interfaz esperaba la respuesta de una sola petición larga, que se puede perder con la app en segundo plano.
- Arreglo, por capas:
  1. **Servicio en primer plano** (`BusyService`, tipo `dataSync`, permisos `FOREGROUND_SERVICE` y `FOREGROUND_SERVICE_DATA_SYNC`) mientras dura la conexión con Google o la descarga de la bóveda. Es lo que recomienda la documentación de Android para una tarea que empieza el usuario y sigue en segundo plano. El proceso ni se congela ni pierde la red. El motor lo pide por el canal nativo (`busy`) a través de `Platform.keepRunning`, con un contador por si se solapan, y se para al terminar (y a los 20 minutos por si acaso). Se descartó `shortService` (unos 3 minutos y solo Android 14+), que no basta para elegir cuenta y pasar el segundo paso de verificación.
  2. **«Traer desde Google Drive» como trabajo del motor** (`CloneJob`): la interfaz lo arranca (`vault:cloneStart`) y sigue su estado (`vault:cloneStatus`, evento `vault:cloneChanged` y consulta cada 1,5 s). Las fases son iniciar sesión, conectar, buscar y descargar (con los MB). Se puede cancelar (`vault:cloneCancel`), y al recargar la interfaz se vuelve a la pantalla del trabajo en marcha.
  3. **Dirección pegada** (`GoogleLogins`): el inicio de sesión pendiente se puede consultar (`google:login`), cancelar (`google:cancel`) y completar pegando la dirección de la barra del navegador (`google:paste`). Solo se aceptan direcciones http de 127.0.0.1/localhost con el `state` de este intento; una de otro intento se explica y se sigue esperando. Sirve también al conectar Drive y Gmail en Ajustes.
  4. **Volver a la app**: la página de la dirección local tiene en Android un botón «Volver a CRM Mellow» (`intent://volver#Intent;scheme=cc.yellowmellow.crm;package=…;end`, filtro VIEW sin datos en `MainActivity`, que solo trae la app al frente).
  5. **Tiempos y errores**: 10 minutos para iniciar sesión; 20 s por intento de canje (con los reintentos de D-117); en Drive, 30 s para que conteste cada petición y una descarga se da por perdida tras 60 s sin recibir nada. Mensajes concretos para `invalid_client`, `invalid_grant`, `unauthorized_client`, la API de Drive sin activar (`SERVICE_DISABLED`), acceso rechazado, otra cuenta sin bóveda y sin conexión (incluido el permiso «Red» de GrapheneOS).
- La página de inicio de sesión de Google sigue siendo siempre la real (la app solo abre https). Los tests traducen esa dirección al Google falso.
- Pruebas:
  - Unitarias, contra un Google falso por HTTP (`tests/support/fake-google-server.ts`, con PKCE): flujo normal, dirección pegada (buena, de otro intento, no válida), cancelar, un inicio de sesión que pisa a otro, acceso denegado, tiempo agotado, cortes de red en el canje, cancelar durante los reintentos y cada fallo de «Traer» con su mensaje.
  - De interfaz en el móvil (`tests/e2e-mobile/google.spec.ts`, con su propio motor): conectar Drive en Ajustes pegando la dirección, traer la bóveda con el navegador que vuelve solo (y el botón de volver), cada fallo con «Volver a intentarlo», cancelar y retomar tras recargar, y cortes de red.
  - En el emulador de Android 15 del CI, una sonda (`src/mobile/background-probe.ts`) manda la app al fondo más de 10 s y llama a la dirección local como haría el navegador. Lo hace sin el servicio (para ver el fallo de antes) y con él, y el CI falla si con el servicio el motor no contesta o no tiene red en segundo plano.
- Arreglado de paso: tras traer una bóveda, la siguiente vez que se abría «Traer desde Google Drive» la pantalla se cerraba sola porque reutilizaba el estado «hecho» guardado en la interfaz. Ahora se pide siempre al motor al abrirla.

### D-119 · Pantalla de contraseña en el móvil y animación aleatoria por defecto (v0.17.0)

- Problema del usuario: en el móvil la pantalla de contraseña «se veía mal y se cortaba». Con capturas a 412×839, 360×640 y 412×420 (teclado abierto) se vieron tres fallos:
  - el contenido centrado en vertical se salía por arriba al no caber, tapado por la cabecera y sin poder desplazarse;
  - la animación quedaba pequeña y encima del campo de la contraseña;
  - salía la ruta interna de la bóveda.
- Arreglo:
  - `align-content: safe center` en las pantallas de entrada (si no cabe, empieza arriba y se desplaza);
  - en pantallas estrechas, la animación va encima del formulario (no detrás) y se oculta con menos de 560 px de alto (teclado abierto);
  - el botón principal ocupa todo el ancho y la ruta no se muestra;
  - márgenes más pequeños.
- La animación por defecto pasa a «Una distinta cada vez». Hasta la 0.16.9 se guardaba «gravedad» en la configuración aunque nadie la eligiera, así que se añade `lockAnimationChosen`. Sin esa marca se usa la aleatoria; elegir una en Ajustes la pone y se respeta.

### D-120 · Actualizar desde la app con la huella SHA-256 comprobada (v0.17.0)

- Problema del usuario: el aviso de versión nueva «no acaba de ir bien»: no salía o tardaba mucho. Además, quería actualizar desde la app también en el escritorio.
- Causa del retraso: se consultaba como mucho una vez al día por proceso y el resultado se guardaba en memoria. Con versiones seguidas el mismo día, el aviso llegaba con horas de retraso.
- Ahora se consulta a los 5 s de abrir la bóveda y cada hora, como mucho una vez cada 30 minutos. GitHub permite 60 consultas por hora sin token.
  - En Ajustes → Actualizaciones hay un botón «Buscar ahora» (consulta siempre, aunque el aviso esté apagado).
  - Se ve la última comprobación y, si falló, por qué.
- «Actualizar» (`updates:install`) baja el archivo de esta instalación desde la versión publicada, comprueba su huella e instala. Cada sistema tiene su destino (`UpdateTarget`):
  - **Windows**: el instalador NSIS se abre y la app se cierra, subiendo antes lo pendiente.
  - **AppImage** (`APPIMAGE`): se baja junto al que está en uso, ocupa su lugar con el mismo nombre (los accesos directos siguen valiendo) y la app se vuelve a abrir.
  - **.pacman**: sin contraseña de administrador no se puede instalar. Se deja en Descargas y se da el comando `sudo pacman -U "…"` para copiar.
  - **Android**: el motor baja el APK a la caché y el lado nativo lo instala con `PackageInstaller` (sesión de instalación del sistema, sin bibliotecas extra). Android pide confirmación y, la primera vez, abre el ajuste de «Instalar apps desconocidas» para CRM Mellow (permiso `REQUEST_INSTALL_PACKAGES`). Solo se instalan APKs de la carpeta de actualizaciones de la app; al estar firmado con la misma clave, se instala encima y los datos se quedan.
  - Sin empaquetar (desarrollo) no hay destino: solo se avisa y se enlaza la página.
- Seguridad:
  - solo se bajan archivos cuya dirección empieza por `https://github.com/ISawSau/CRM-MELLOW-01/releases/download/` y cuyo nombre no lleva rutas;
  - la huella SHA-256 es la que da GitHub en `assets[].digest` (documentación de la API REST, «Get the latest release») o, si falta, la de `SHA256SUMS.txt` de la misma versión;
  - sin huella no se instala, y si no coincide el archivo se borra y se avisa.
- La descarga se da por perdida si no recibe nada en 60 s. Los tests del PC (móvil) nunca consultan GitHub.
- Descartado `electron-updater`: no sirve para .pacman ni Android, y habría que publicar `latest.yml` además de los instaladores.

### D-121 · Tablas como el Administrador de anuncios de Meta: barra horizontal siempre a la vista (v0.17.0)

- Problema del usuario: en las tablas anchas la barra para desplazarse en horizontal quedaba debajo de la última fila, y había que bajar del todo para usarla.
- Las tablas de datos (Clientes, Tareas…) ya ocupaban el alto de la ventana. Las de estilo Ads Manager (`.meta-table-scroll`: Campañas, Creatividades, Facturación y Comparar) crecían con sus filas.
- Ahora no pasan del alto de la ventana (`max-height: max(320px, 100dvh − 150 px)`, 200 px en el móvil por sus barras). Como en Meta, las filas se desplazan dentro, la cabecera queda fija (ya era `sticky`) y la barra horizontal se ve siempre. Un test de Campañas lo comprueba.

### D-122 · En el móvil todo cabe en la pantalla (v0.17.1)

- Problemas del usuario en el móvil:
  - en Perfil, al desplazarse, la foto y la tarjeta se quedaban fijas y se montaban sobre lo demás;
  - en las tablas (Clientes…) la columna del nombre se quedaba fija y tapaba las demás;
  - los ajustes de sección y confirmaciones como «Vaciar la papelera» salían desplazados a un lado;
  - en Campañas, las migas («Campañas › conjunto › anuncio») iban encima de las estadísticas, y estas salían de una en una y muy grandes;
  - en Análisis todo salía junto y montado.
- Causas y arreglos:
  - **Perfil:** la tarjeta era `sticky` también con una sola columna. Con 900 px o menos pasa a `static`, y en el móvil la foto mide como mucho 128 px.
  - **Tablas:** en el ordenador la selección y el nombre siguen fijos a la izquierda. En el móvil ocupaban media pantalla, así que se desplazan con todo.
  - **Diálogos:** la animación de entrada (`motion-pop-in`) centraba con `translateX(-50%)` y, al quedarse en su último fotograma (`both`), empujaba media pantalla a la izquierda la hoja que el móvil pone abajo. En el móvil suben con su propia animación y su contenido se ajusta al ancho (`minmax(0, 1fr)`).
  - **Menús desplegables** (filtrar, ordenar, columnas, vista…): colgaban de su botón y se salían por la derecha. En el móvil son hojas a lo ancho, abajo.
  - **Filas con columnas fijas** (campos de la sección, opciones de un campo, filtros, papelera, cuentas de Meta): en el móvil se reparten en dos líneas. Las pestañas que no caben se desplazan a lo ancho.
  - **Estadísticas** (`.kpis`: Campañas, Inicio, Análisis): siempre dos por fila en el móvil, más compactas (también en móviles de 360 px).
  - **Campañas:** las migas van justo encima de la tabla, debajo de las estadísticas, en el móvil y en el ordenador (es la tabla la que cambia de nivel).
  - **Análisis:** la regla que pasaba a una columna toda rejilla de la página dejaba los widgets, que ocupan 3, 6 o 12 columnas, en columnas implícitas montadas unas sobre otras. Los dashboards tienen ahora dos columnas en el móvil: cifras de dos en dos y gráficos a lo ancho.
- Nuevo test `tests/e2e-mobile/layout.spec.ts`, con datos de ejemplo y Meta falso. Recorre Perfil desplazado, Clientes, ajustes de sección y de un campo, menús y filtros, Papelera con su confirmación, Campañas (también a 360 px) y Análisis. Comprueba que:
  - nada se sale por la derecha (salvo lo que se desplaza a lo ancho);
  - los menús y diálogos caben enteros;
  - nada fijo se monta encima de otra cosa;
  - los widgets no se pisan.

### D-123 · Biblioteca y lector de libros, pensado para el móvil (fase 15, v0.18.0)

- **Petición del usuario:** un lector de PDF y ebooks dentro del CRM, con interfaz a su gusto y seguimiento de páginas, sobre todo para el móvil. Para leer, no para estudiar: sin subrayados, notas, búsqueda ni repaso (los descartó).
- **Librerías:**
  - EPUB, MOBI, AZW3 (KF8), FB2 y CBZ: con **foliate-js 1.0.1** (MIT; trae zip.js, BSD-3, y fflate, MIT). Es la librería del lector Foliate, en JavaScript puro, sin dependencias y sin cargar el libro entero. epub.js se descartó porque solo lee EPUB y lleva sin publicarse desde 2023.
  - PDF: con **pdf.js**, que ya se usaba, en su compilación «legacy». La normal usa `Map.getOrInsertComputed`, que aún no está en todas las WebView de Android (falló en Chromium 141). pdf.js no ejecuta el JavaScript de los PDF.
  - Las dos son dependencias de desarrollo: Vite las mete en la interfaz.
- **Seguridad del ebook:** un EPUB puede traer scripts, y foliate-js necesita estilos inline y marcos `blob:`, que la CSP de la app prohíbe. En lugar de relajarla, el ebook se pinta en un **marco con otro origen y su propia CSP** (`src/main/reader-csp.ts`):
  - **Escritorio:** `crm-reader://reader`, esquema propio que solo sirve `reader.html` y los scripts y estilos compilados. En desarrollo, el mismo servidor de Vite con el otro nombre del equipo local (localhost ↔ 127.0.0.1).
  - **Android:** otro puerto del servidor local, sin secreto, porque solo sirve el código del APK, sin API ni bóveda.
  - **La CSP del lector:**
    - `script-src 'self'`: los scripts del libro no se ejecutan, porque cada capítulo es un marco `blob:` que hereda esta política;
    - estilos inline y `blob:` permitidos;
    - `connect-src blob:` (sin red);
    - `frame-ancestors` solo la app.
  - Además, antes de pintar cada capítulo se quitan del contenido scripts, marcos, objetos, formularios, `meta http-equiv` y manejadores `on*`.
  - **Comunicación:** el marco no ve `window.api` (otro origen, y el preload solo va en el marco principal), ni el DOM de la app. Recibe los bytes del libro por `postMessage` y contesta lo mismo, comprobando origen y ventana.
  - **Cambios en la CSP de la app:** solo `frame-src` (el origen del lector) y, en escritorio, `connect-src vault:` para leer el libro de la bóveda. Los marcos solo pueden navegar al lector y a sus `blob:` (`will-frame-navigate`); un enlace de un libro se abre fuera si es https.
  - Se probó antes un marco `sandbox` sin origen (opaco). foliate-js no puede entrar en sus propios marcos `blob:` y no funciona.
- **Los PDF se leen por trozos:** `PDFDataRangeTransport` con peticiones Range al almacén cifrado, que ya descifraba por trozos de 1 MiB. Un PDF de cientos de MB no entra entero en la memoria del móvil. Los ebooks se pasan enteros: suelen ocupar pocos MB.
- **Datos:**
  - **Ficha del libro:** cada libro es un registro de la entidad de serie `libro` (sección «Biblioteca», grupo 04 personal; las colecciones pasan al 05). Así tiene vistas, filtros, papelera y búsqueda.
  - **Portada:** la miniatura cifrada del archivo (`files:setMeta`).
  - **Posición y ratos de lectura:** van en tablas propias (`book_progress` y `reading_sessions`, migración 0008, que solo crea tablas), no en el historial de cambios: cada página pasada no es un cambio que deshacer.
  - **Apariencia y objetivo anual:** en los ajustes cifrados de la bóveda. La apariencia es una por tipo de equipo (`books.prefs.movil` y `books.prefs.escritorio`).
  - Todo cuenta como cambio para la sincronización.
- **Móvil:**
  - En Android los libros se bajan de la nube aunque pasen del límite de 25 MB de descarga automática (`alwaysDownload`): son para leerlos allí.
  - Mientras se lee, `MainActivity` (petición nativa `reading`):
    - deja la pantalla encendida (`FLAG_KEEP_SCREEN_ON`);
    - oculta las barras del sistema, que vuelven deslizando;
    - si se pide, pasa página con los botones de volumen.
  - En escritorio, `powerSaveBlocker` evita que se apague la pantalla.
  - «Atrás» cierra el lector.
- **Ratos de lectura:**
  - Cuenta el tiempo con el libro a la vista y pasando páginas. Más de 3 minutos sin pasar página o la app en segundo plano no cuentan.
  - Se guarda cada 30 s y al cerrar, con el mismo id (sin duplicados); un rato de menos de 20 s no se guarda.
  - El día es el de la zona horaria del perfil. La racha cuenta los días con al menos un minuto.
  - El tiempo que queda sale de tu ritmo en ese libro, con al menos 5 minutos leídos; antes, uno de serie.
- **Formatos:**
  - El selector del móvil no filtra por tipo: con filtro, Android esconde los MOBI y AZW3, que no tienen un tipo reconocido.
  - Lo que no es un libro se avisa y no se añade.
  - Un archivo que ya estaba (misma huella) no se repite.
- **Tests:**
  - **Unidad:** el servicio, la descarga en el móvil, las CSP y el puerto del lector.
  - **Interfaz, en escritorio y en el móvil:** con un EPUB (portada, índice y contenido hostil) y un PDF hechos en el propio test. Comprueban añadir, leer pasando página, el índice, la apariencia, volver donde se estaba, terminar, que nada del libro llega a la app y que el marco no ve `window.api`.

### D-124 · Sincronización que no se queda colgada y letra del lector a medida (v0.18.1)

El usuario veía en el móvil «sincronizando» sin fin al sincronizar con Drive y pidió que el móvil no se apagara mientras sincroniza. Para el lector pidió poder cambiar la letra: en libros antiguos cuesta leerla o sale muy pequeña.

- **Causa del cuelgue:** ninguna llamada a Drive tenía límite de tiempo (solo el cuerpo de una descarga). En una red de móvil, una conexión que se queda a medias (cobertura, cambio de wifi a datos, la pantalla que se apaga y Android que congela la app) deja la petición esperando para siempre. Además, desde la 0.18.0 el móvil baja todos los libros, aunque sean grandes, sin enseñar progreso.
- **`DriveRemote`:**
  - Cada llamada tiene 60 s, y el cuerpo se lee dentro de ese plazo.
  - Fallos de red, 429, 5xx y 403 por límite de uso se repiten con espera: 1, 4, 15 y 30 s. Un 401 u otro 4xx no se repite.
  - **Subida reanudable:** se hizo según la guía «Resume an interrupted upload» de Drive. Si un trozo falla, la app pregunta a Drive cuánto tiene (PUT vacío con `Content-Range: bytes */total`, que responde 308 con `Range`) y sigue desde ahí. Si la sesión ha caducado (404 u otro 4xx), abre otra. Un trozo que no avanza cuenta como fallo, para que no dé vueltas sin fin. Cada trozo tiene 5 minutos.
  - **Descarga:** si se corta, sigue desde el byte en que iba con `Range` (206). Las descargas no se reintentan por dentro y por fuera a la vez: los reintentos no se multiplican.
- **`SyncService`:**
  - El estado lleva `progress`: paso (comprobando, subiendo o bajando), archivos y bytes. Avisa a la interfaz como mucho cada 400 ms.
  - Baja primero lo pequeño.
  - Si un archivo no baja, sigue con los demás y al final da el error. La sincronización siempre acaba en «sincronizado» o en «error».
- **Despierto mientras sincroniza:**
  - `hold` en la sincronización junta `keepRunning` (el servicio en primer plano de D-118, tipo `dataSync`) y `keepAwake`, nuevo en `Platform`.
  - En Android, `keepAwake` es la petición nativa `awake`: `FLAG_KEEP_SCREEN_ON` mientras se lee o se sincroniza.
  - En el escritorio, `powerSaveBlocker('prevent-app-suspension')`.
  - Se suelta también si la sincronización falla.
- **Interfaz:** una barra fina con el progreso (con el total o, si aún no se sabe, una que se mueve sola) en Ajustes, en Perfil y bajo la barra superior del móvil. El texto del estado dice qué hace, por ejemplo «subiendo · 3 de 12 archivos · 4,5 MB de 20 MB».
- **Tipos de letra:**
  - Literata, Atkinson Hyperlegible y OpenDyslexic, de Fontsource (OFL 1.1, juego latino, normal y negrita con sus cursivas). Van dentro de la app, sin descargas de internet. Cada una es un trozo de código aparte que solo se carga al elegirla (OpenDyslexic ocupa unos 600 KB).
  - En el marco del lector se convierten en direcciones `blob:` para las `@font-face` de cada capítulo: su CSP ya admite letras de `blob:`, así que no se abre nada.
  - En el panel, cada botón enseña su letra: se registra con `FontFace` desde los bytes, sin abrir la CSP de la app.
  - Sus licencias van en `licencias/` de los instaladores y del APK, junto con las de las letras de la interfaz (Archivo, DM Sans, JetBrains Mono), que faltaban.
- **Más ajustes de la letra:**
  - **Tamaño hasta el 400 %:** de 10 en 10 hasta el 200 % y de 25 en 25 por encima.
  - **Grosor:** «más gruesa» (`-webkit-text-stroke` de 0,025 em, vale para cualquier letra) o negrita.
  - **Espaciado:** cuatro niveles de espacio entre letras y entre palabras.
- **PDF escaneados:** la letra de un PDF no se puede cambiar, es una imagen. Lo que ayuda en un escaneado antiguo:
  - **Realzar el texto:** filtro CSS en el canvas, gris con más contraste. El papel amarillento se aclara y la tinta gastada se oscurece. Se combina con invertir los colores.
  - **Recortar márgenes:** 4, 7 o 10 % por lado, con `transform` de pdf.js, para que el texto salga mayor en la pantalla del móvil.
- **Arreglo de paso:** los grupos de botones del lector usan `aria-checked` (son radios) y no se marcaban como elegidos. Ahora sí.
- **Tests:**
  - **Unidad:**
    - Drive que no responde, sin red, 503 y 401.
    - La red que no vuelve.
    - Respuesta de un trozo perdida y sin red (sigue en la misma sesión).
    - Sesión caducada.
    - Descarga cortada a medias.
    - El progreso y el «despierto» de la sincronización.
    - Drive colgado que acaba en error.
    - Un archivo que no baja sin parar los demás.
  - **Interfaz, móvil y escritorio:**
    - La letra se carga de verdad en el capítulo, también en `crm-reader://`.
    - Negrita y espaciado.
    - El tamaño hasta el 400 %.
    - PDF realzado y recortado.

### D-125 · Sincronización por cambios, sin conflictos y casi al momento (v0.19.0)

El usuario veía que cada sincronización bajaba todo de cero. Pidió que solo bajara lo nuevo, que los libros y el progreso estuvieran a la vez en el ordenador y el móvil, y que se sincronizara solo al cerrar, rápido y sin notarse. Eligió: solo los cambios (con fusión automática), casi al momento, los libros también con datos móviles y los datos de Meta sincronizados.

- **El problema:**
  - El formato 1 trataba `crm.db` como un solo archivo: cualquier cambio (pasar una página) subía y bajaba la base de datos entera, con todas las métricas de Meta.
  - Cada bajada dejaba además una copia completa «antes de sincronizar» que nunca se borraba.
  - Dos equipos con cambios a la vez daban un conflicto que había que resolver a mano.
- **Registro de cambios por fila (`src/main/sync/changes.ts`):**
  - **Captura:** disparadores TEMP sobre cada tabla.
    - Viven solo en la conexión abierta: no van dentro de la base de datos (ni en las instantáneas) y no ven las migraciones ni la siembra de serie, que cada equipo hace igual.
    - Cada escritura deja la identidad de la fila en `sync_outbox` (lo que falta por subir) y su reloj en `sync_rows`, quién la cambió por última vez (migración 0009, que solo crea tablas).
    - Usan funciones en JavaScript (`db.function`) para el reloj y para saber si se está capturando.
    - Dentro del disparador no hay «OR REPLACE» ni «ON CONFLICT»: los sustituiría el de la sentencia que lo dispara.
  - **Reloj híbrido:** milisegundos que nunca retroceden y avanzan con lo que llega de otros equipos. Si dos cambios empatan, decide el id del equipo.
  - **Qué no viaja:**
    - `ad_jobs` (la cola de Meta de cada equipo) y el índice de búsqueda, que se rehace al aplicar;
    - los ajustes `sync.*` y `backups.last`, que son de cada equipo.
  - **Identidad natural:** `history`, `versions` y `alert_events` tienen id autonumérico (dos equipos darían el mismo número a filas distintas), así que se identifican por sus columnas naturales.
  - **Al aplicar:** gana el cambio más reciente de cada fila, y un cambio local pendiente que pierde sale de la cola. Una fila que choca con una regla de unicidad del equipo se salta.
  - **Rendimiento:** las sentencias se preparan una vez y el aviso de «hay cambios» es uno por tanda, no uno por fila. 20.000 filas viajan en unos 5 paquetes y en torno a un segundo.
  - **Sin destino configurado no se apunta nada**, para que la cola no crezca sin fin.
- **Paquetes (`packs.ts`):**
  - JSON comprimido y cifrado con AES-256-GCM. El nombre del paquete va como datos asociados: un paquete no se puede hacer pasar por otro.
  - La clave sale de la de los archivos de la bóveda: es la misma en todos los equipos y no cambia al rotar la clave maestra.
  - Hasta 4.000 filas o 4 MB por paquete (si no caben, se parten). Así va siempre por la subida simple de Drive.
  - Un paquete puede llevar el `vault.json` nuevo cuando cambia la contraseña. Se adopta solo si es de la misma generación de clave, y se conserva el número de migraciones de cada equipo.
- **Formato 2 en la nube:**
  - `sync.json`: época, instantánea actual y la anterior, con qué paquetes de cada equipo incluyen.
  - `snapshots/<id>/` y `changes/<época>/<equipo>-<n>.bin`.
  - Cada instantánea lleva dentro `sync.snapshot` (qué es). Así un equipo nuevo (traído de Drive, o una carpeta copiada) empieza en ella sin volver a bajarla. Aplicar otra vez paquetes que ya tenía no cambia nada.
  - **Id de cada equipo:** `.equipo.json` en la carpeta de la bóveda, con el nombre del equipo y la ruta. Una copia de la carpeta en otro sitio es otro equipo.
- **Ciclo de una sincronización:**
  1. Sube primero lo propio: los archivos que faltan y luego los paquetes.
  2. Baja los paquetes nuevos de cada equipo, en orden.
  3. Si es el ordenador y hay 150 paquetes o la instantánea tiene más de una semana, sube una instantánea nueva. Antes comprueba que nadie se ha adelantado. Luego borra los paquetes que ya cubría la anterior: siempre queda un intervalo de margen. El móvil no hace instantáneas hasta los 2.000 paquetes: subir la base de datos entera con datos móviles es justo lo que se quería evitar.
  - **Equipo atrasado:** si faltan paquetes que ya se borraron, baja la instantánea y vuelve a aplicar encima lo que tenía sin subir, con su hora.
  - Eso se guarda antes cifrado en la bóveda (`.cambios-pendientes.bin`, junto con sus ajustes propios). Si la instantánea pide otra contraseña (rotación de clave), espera ahí a que se desbloquee.
- **Épocas:**
  - Una época empieza al pasar del formato 1, al rotar la clave maestra o al restaurar una copia.
  - **Rotar la clave:** primero se traen los paquetes de los demás, que no dependen de la clave maestra, y luego se sube la base de datos recifrada.
  - **Paso del formato 1:** si la nube es más nueva y aquí no hay cambios, se baja como antes; luego la época nueva sale de lo de aquí y se borran `crm.db` y `vault.json` de la raíz.
  - **El único aviso que queda:** un equipo que llega del formato 1 con cambios sin subir, cuando la nube ya está en el 2. Ahí se pregunta como antes, y la otra versión queda como copia.
- **Casi al momento y sin que se note:**
  - unos segundos (4 s) después de cada cambio;
  - cada minuto con la app a la vista;
  - al volver a la ventana (escritorio, como mucho cada 15 s) o a primer plano (Android, aviso nativo nuevo `/native/foreground`);
  - al cerrar, bloquear o pasar a segundo plano.
  - **Las automáticas** no cambian el estado a «sincronizando» ni avisan a la interfaz, salvo que muevan algo grande (más de 256 KB o más de 5 paquetes) o traigan cambios. Sin red no dan error.
  - **El servicio en primer plano y la pantalla encendida** se piden siempre a mano y al pasar a segundo plano. En las automáticas, solo si resultan grandes.
- **Interfaz y motor al día:** al aplicar, la búsqueda se reindexa (todo si cambian campos o colecciones; si no, solo los registros tocados), se vacían las cachés del motor de datos y se avisa a la interfaz: datos, biblioteca, análisis y Meta.
- **Siembra con ids deterministas:** los campos y vistas de serie tienen id derivado de la entidad y la clave (SHA-256 con forma de UUID). Si dos equipos se actualizan a la vez, no crean el mismo campo con ids distintos.
- **Copias «antes de sincronizar»:** se quedan las 3 últimas.
- **Tests:**
  - **Unidad, con tres equipos sobre una carpeta compartida:**
    - cambios a la vez que se juntan, y solo paquetes pequeños;
    - última escritura y borrados;
    - libros, archivos, progreso de lectura y campos nuevos;
    - lo de cada equipo no viaja;
    - un equipo atrasado tras dos instantáneas;
    - contraseña nueva y rotación de clave con cambios pendientes;
    - restaurar una copia;
    - paso del formato 1;
    - paquete manipulado;
    - ids de serie;
    - sin destino no se apunta nada;
    - subida automática sin que se vea;
    - 20.000 filas.
  - **Interfaz:** escritorio con carpeta y móvil con el Google falso, incluido traer la bóveda de Drive.
  - **Emulador:** la sonda de segundo plano (D-118) espera a que la app vuelva a la vista, con el aviso nuevo de primer plano, antes de arrancar el servicio en primer plano. Si no, a veces lo pedía aún en segundo plano y Android lo rechazaba (`ForegroundServiceStartNotAllowedException`).

### D-126 · Al cambiar de época se junta todo, nunca se descarta (v0.19.1)

Con la 0.19.0, tras media hora leyendo en el móvil y sincronizar con Drive, el usuario perdió un libro y todo el progreso de lectura. Después leyó cinco páginas más en el ordenador, cerró la app y en el móvil no había llegado nada.

- **La causa:**
  - Una época nueva sale de la base de datos de un solo equipo y borra los paquetes de las anteriores. Si ese equipo no había bajado aún lo que otro ya había subido, eso desaparecía de la nube.
  - El otro equipo, al ver la época nueva, cambiaba su base de datos por la instantánea llevando encima solo lo que tenía **sin subir**. Lo que ya había subido (el libro, la posición, los ratos de lectura) se perdía también en él.
  - Pasaba con «Quedarme con la de este equipo» en el aviso de conflicto (al llegar del formato 1 con cambios sin subir) y cuando los dos equipos pasaban a la vez del formato 1 al 2: cada uno empezaba su época y ganaba el último.
  - Las cinco páginas: la posición se guardaba 1,5 s después de pasar página y al cerrar la ventana de golpe no llegaba a guardarse. Luego, la época del otro equipo la borraba igualmente.
- **El arreglo:**
  - **Antes de cambiar de época**, el equipo guarda en `.cambios-pendientes.bin` (cifrado, como un paquete) todo lo del usuario además de lo que tenía sin subir: `ChangeLog.dump()`, sin las métricas de Meta (se vuelven a bajar) ni los ajustes propios del equipo.
  - **Después**, primero baja los paquetes de la época nueva y luego junta lo suyo (`ChangeLog.merge()`):
    - entra lo que falta;
    - si la fila está en los dos y tiene `updated_at`, gana la editada más tarde;
    - en los ratos de lectura (sin `updated_at`), el más largo;
    - si no, se queda la de la nube.
    - Lo que gana va a la cola y se sube, así el otro equipo lo recibe.
    - Si el equipo se cierra a medias, el archivo sigue ahí y se junta al volver a abrir.
  - **En la misma época** (un equipo atrasado cuyos paquetes ya se han compactado) basta con lo que tenía sin subir: lo demás ya estaba en la nube. Así no vuelve lo que otro equipo borró.
  - **Restaurar una copia** marca la época como la buena (`authoritative` en `sync.json`): los demás la toman tal cual, sin juntar. Es lo que se pide al restaurar.
  - **Sin diálogos de conflicto:** al llegar del formato 1 con cambios sin subir también se baja la nube y se junta. Si la nube del formato 1 es más nueva, se baja y se junta igual.
  - **Coste aceptado:** algo borrado en un equipo puede volver si el otro aún lo tenía al cambiar de época. Mejor algo de más que algo perdido.
  - **En segundo plano**, un cambio (la página guardada al cerrar) programa la subida en 300 ms en lugar de esperar a volver a la app.
  - **Lector:** guarda la posición medio segundo después de pasar página y, al ocultarse o cerrarse la ventana, al momento, junto con el rato de lectura.
- **Recuperar lo perdido con la 0.19.0:** en el equipo donde se perdió quedan las 3 últimas copias «antes de sincronizar» (Ajustes → Copias de seguridad). Si se restaura la de antes de la pérdida, esa época manda y llega a los demás.
- **Tests:**
  - el caso del usuario: el móvil sube un libro con su archivo, la posición y media hora de lectura; el ordenador empieza otra época sin bajarlo; los dos acaban con todo (falla con el código de la 0.19.0);
  - si los dos cambian la misma fila, gana la editada más tarde;
  - ponerse al día en la misma época no resucita lo borrado;
  - del formato 1 con cambios sin subir: se juntan sin preguntar y llegan al otro equipo;
  - restaurar una copia sigue mandando.

### D-127 · El móvil usa un SQLite más antiguo: se prueba con él (v0.19.2)

Al sincronizar en el móvil con la 0.19.x salía: «qualified table names are not allowed on INSERT, UPDATE, and DELETE statements within triggers».

- **La causa:**
  - El móvil lleva SQLite 3.49.2, el de better-sqlite3-multiple-ciphers 11.10.0, la última versión que admite el Node 18 de nodejs-mobile (D-101). El escritorio lleva la 3.53.4.
  - La 3.49 no admite nombres con esquema (`main.sync_outbox`) dentro de un disparador, aunque sea temporal. Los disparadores del registro de cambios (D-125) los usaban, así que en el móvil no se instalaban y la sincronización fallaba siempre.
  - Los tests no lo vieron porque corren con el SQLite del escritorio. La autoprueba del APK en el emulador no sincronizaba.
- **El arreglo:**
  - Los disparadores escriben en `sync_outbox` y `sync_rows` sin calificar. Un disparador temporal busca primero en `temp` y luego en `main`, y en `temp` no hay tablas con esos nombres. La tabla vigilada sigue calificada (`ON main.tabla`), que sí se admite.
- **Otro fallo que salió al probar con la 3.49:**
  - Rotar la clave maestra en el móvil daba «Rekeying is not supported in WAL journal mode».
  - Ahora `rekeyDb` vuelca el WAL, pasa al modo normal, cambia la clave y vuelve al WAL.
- **Para que no vuelva a pasar:**
  - **Trabajo nuevo en el CI, «Tests con el SQLite del móvil»:** pasa todos los tests unitarios con el módulo que lleva la app de Android. La versión se lee de `mobile/package.json`, y Vitest lo usa en lugar del de escritorio con `CRM_SQLITE_MOVIL`. El APK no se compila si falla.
    - Corre con Node 22: Vitest ya no funciona con el 18 y ese módulo no tiene binario para el 24.
  - **La autoprueba** (escritorio y APK en el emulador) sincroniza ahora una bóveda de prueba con una carpeta, apunta un cambio y lo sube como paquete (`src/main/sync/self-check.ts`). Así se prueba con el SQLite real de cada plataforma.
  - **Test nuevo** de esa comprobación. Falla con el código anterior y el SQLite del móvil.
- **Al actualizar:**
  - El móvil no había llegado a sincronizar con el formato 2. Su primera sincronización baja la nube y junta lo suyo (D-126), así que lo hecho en él desde la 0.19.0 no se pierde.
  - Lo hecho en el móvil mientras fallaba no quedó apuntado como cambio. Igualmente llega: al juntar entra lo que falta y, si está en los dos, gana lo editado más tarde.
- **CI de la versión:**
  - Los tests de la interfaz móvil usaban puertos fijos (472xx). Ese rango es el que Linux reparte a las conexiones salientes (32768–60999), y en main una conexión del runner ocupó el del motor (EADDRINUSE). Ahora usan 172xx, fuera de ese rango.
  - Al publicar, la etiqueta apunta al commit que se ha compilado (`--target`), no al del primer intento, que es el que guardaba el borrador.

### D-128 · Android: la WebView deja cargar los marcos del lector (v0.20.0)

En el móvil los EPUB se abrían en blanco.

- **La causa:**
  - La app de Android decide en `shouldOverrideUrlLoading` qué carga la WebView: la propia app sí; todo lo demás se mandaba al navegador del sistema (solo https y mailto) y no se cargaba.
  - La documentación de Android lo avisa: «This method may be called for subframes and with non-HTTP(S) schemes». El lector de ebooks (D-123) pinta cada capítulo en un marco `blob:` dentro de su propio marco, en otro puerto local. Esos marcos se bloqueaban y el libro quedaba en blanco.
  - El PDF se pinta en un lienzo, sin marcos, y por eso sí se veía. Los tests del móvil corren en Chromium, sin esta capa de Android, y no lo veían.
- **El arreglo:**
  - La decisión pasa a `Navigation.decide(url, origen de la app, ¿ventana principal?)`, en Java sin Android:
    - la app se carga;
    - en la ventana principal, lo demás se abre fuera;
    - en un marco se cargan las direcciones locales (`http://127.0.0.1:…`, `blob:http://127.0.0.1:…`, `about:blank`) y nada más.
  - Lo que puede ir en cada marco ya lo limitan la CSP de la app (`frame-src` solo el origen del lector) y la del lector (`frame-src blob:`).
- **Test:** `tests/android/NavigationTest.java`, sin dependencias. Se pasa con `npm run test:android` y en el CI, en «Lint, tipos y tests».

### D-129 · Barra inferior del móvil a tu gusto (v0.20.0)

- En Ajustes → Barra inferior, que solo sale con la pantalla estrecha, se eligen hasta 5 secciones y su orden; «Más» (el menú completo) va siempre al final.
- Vale cualquier sección, también las colecciones propias, la Papelera y Ajustes.
- Se guarda con la apariencia (`appearance.tabs`), así que viaja con la bóveda. Vacía, son las de serie: Inicio, Clientes, Tareas y Campañas. Una sección que ya no existe (una colección borrada) simplemente no sale.

### D-130 · El móvil sigue desbloqueado un rato tras salir de la app (v0.20.0)

El usuario no quiere escribir la contraseña cada vez que abre la app en el móvil. Pidió que siga desbloqueada unos 15 minutos aunque cierre la app.

- **Antes:** al apagar la pantalla se bloqueaba al momento. Al quitar la app de Recientes, Android cerraba el proceso y la clave, que solo está en memoria, se perdía.
- **Ahora:** al apagar la pantalla o salir de la app (otra app, Recientes, quitarla de Recientes), la bóveda sigue abierta los minutos elegidos y luego se bloquea.
  - Opciones: al momento, 1, 5, 15, 30 o 60 minutos; por defecto 15. Se elige en Ajustes → Bloqueo automático, solo en el móvil, y se guarda en la bóveda (`security.awayMinutes`).
  - **El motor** (`src/main/away-lock.ts`) cuenta desde que sales.
    - Si vuelves antes, sigue abierta.
    - Si el temporizador no llegó a saltar (móvil dormido) y vuelves tarde, se bloquea antes de enseñar nada.
    - Mientras estás fuera manda este plazo, no el de inactividad, que vuelve a empezar al volver.
  - **El lado nativo** pide, al salir (`onPause`, aún con la app a la vista, que es cuando Android deja hacerlo), el servicio en primer plano.
    - Con él el proceso sigue vivo aunque se quite la app de Recientes.
    - Su aviso dice que sigue desbloqueada y trae un botón **Bloquear**.
    - Se suelta al volver, al bloquear o, por si acaso, al minuto de acabar el plazo.
  - **El servicio** es el de la conexión con Google (D-118), que ahora lleva la cuenta de quién lo necesita (trabajo o «fuera»). Si se suelta antes de arrancar del todo, se para él solo después de `startForeground`, para que Android no cierre la app.
- **Lo que no se hace:** la clave nunca sale de la memoria del motor. No se guarda envuelta con el Keystore de Android: sería una credencial fuera de la base de datos cifrada, contra las reglas del proyecto. Por eso, si Android cierra el proceso (falta de memoria, forzar detención, reiniciar), hay que volver a escribir la contraseña.
- **Riesgo aceptado:** quien tenga el móvil desbloqueado en esos minutos entra sin contraseña. El bloqueo del propio móvil sigue protegiendo, y con «Bloquear al momento» se vuelve al comportamiento anterior.
- **Tests:**
  - unidad del plazo (volver a tiempo, caducar, móvil dormido, 0 minutos, dos salidas seguidas, bloqueo por otro motivo);
  - el ajuste se guarda en la bóveda;
  - interfaz del móvil: apagar la pantalla y salir no bloquean; con «al momento», salir bloquea.

### D-131 · Sincronización ligera: menos datos y menos esperas en el móvil (v0.20.1)

El usuario vio que el móvil había bajado unos 600 MB y que, tras leer en el ordenador, al abrir el móvil tardaba mucho («sincronizando … de 72») y gastaba datos móviles sin avisar.

- **Causas encontradas (medidas con un Drive simulado):**
  1. Meta se vuelve a bajar cada hora en los dos equipos. Se borraba y reinsertaba la ventana de 7 días con un `fetched_at` nuevo, así que miles de filas iguales viajaban cada hora (en el test, 144 filas de una cuenta pequeña).
  2. Cada página leída era un cambio, y cada cambio, a los 4 s, un paquete: 50 páginas, 50 paquetes. El otro equipo los bajaba de uno en uno.
  3. El móvil bajaba solo todos los archivos de hasta 25 MB y todos los libros, también con datos móviles.
  4. Cada comprobación (una por minuto) volvía a buscar en Drive las carpetas: 6 peticiones para no traer nada. Y un archivo que faltaba en la nube se buscaba cada minuto.
- **Arreglos:**
  - Meta escribe solo lo distinto (`writeChanged`: `INSERT … ON CONFLICT DO UPDATE` y borra solo lo que ya no está), y los disparadores de `UPDATE` no apuntan nada si solo cambian `fetched_at`, `synced_at` o `updated_at`. Volver a bajar lo mismo: 0 filas.
  - Las subidas automáticas, como mucho una cada 2 minutos (`MIN_PUSH_GAP_MS`); lo que llega mientras se sube espera al siguiente hueco. Al cerrar, bloquear, pasar a segundo plano o a mano se sube al momento, como antes. 50 páginas: de 50 paquetes a 6 en el test (con el hueco reducido); en la vida real, como mucho 30 por hora leyendo.
  - El móvil baja hasta 6 paquetes a la vez (`PULL_PARALLEL`) y los aplica en orden.
  - El destino de Drive se reutiliza 15 minutos con los ids ya encontrados; si un id recordado ya no vale (404), se busca otra vez. A mano o tras un error se olvida todo. Mirar si hay algo nuevo: 2 peticiones y menos de 1 KB.
  - Un archivo que no está en la nube no se vuelve a buscar hasta pasados 30 minutos (a mano, sí).
  - **Datos móviles:** Android dice si la red es de pago por uso (`NetworkCapabilities.NET_CAPABILITY_NOT_METERED`, permiso `ACCESS_NETWORK_STATE`; ante la duda, se considera de pago). Con ella:
    - solo viajan los cambios y las miniaturas;
    - un archivo o libro se baja al abrirlo (el servidor local lo pide antes de servir `/vault/file/<id>`; el lector enseña «Bajando el libro…»);
    - Meta no se actualiza sola (con el botón, sí);
    - el ajuste del móvil «Con datos móviles, bajar también libros y archivos» (`sync.mobileFiles`, de este equipo, no viaja) vuelve al comportamiento anterior.
- **Tests:** `tests/unit/sync-light.test.ts` (Meta repetida no apunta nada; un cambio real sí viaja) y `tests/unit/sync-measure.test.ts` (paquetes al leer, peticiones a la vez al bajar, peticiones y bytes al mirar, datos móviles, bajar al abrir, el ajuste, archivo perdido, Meta con datos móviles), más el servidor móvil pidiendo un archivo que falta.

### D-132 · El tamaño de letra vale para todos los libros y las páginas son de pantalla (v0.20.2)

El usuario abrió un EPUB con la letra muy pequeña, pidió una opción de tamaño y vio que la app contaba unas 5 «páginas» en lo que en pantalla eran 2.

- **Por qué el tamaño no hacía nada:** el ajuste (del 60 al 400 %) cambiaba solo la letra base (`html { font-size: X% }`). Muchos libros fijan la suya en píxeles (`p { font-size: 11px }`) y esa no cambiaba.
- **Arreglo:** al cargar cada capítulo (antes de paginarlo), el marco del lector:
  - mide los tamaños del propio libro con la base a 16 px;
  - toma como letra normal la que lleva más texto;
  - pone a cada elemento su tamaño en `rem` en proporción, de 0,5 a 4 veces, con `!important` en línea.
  - Así, el texto normal es exactamente el tamaño elegido (al 100 %, 16 px), los títulos siguen más grandes y las notas más pequeñas. Los libros de maquetación fija (cómics, `pre-paginated`) no se tocan.
- **A− y A+** en la barra de arriba del lector de ebooks, para no tener que entrar en Apariencia. Avisan del tamaño con un mensaje breve («Letra al 110 %»).
- **Páginas de pantalla:** antes se enseñaban las «posiciones» de foliate (trozos de 1.500 caracteres, como las de Kindle), que no se parecen a lo que se ve. Ahora:
  - con las pantallas que ocupan los capítulos ya abiertos (con la letra y el tamaño de ventana de ahora) se calcula cuántos caracteres caben en una;
  - de ahí sale el total del libro y la página actual («Página 12 de 340»);
  - con otra letra o al cambiar la ventana se vuelve a medir.
  - Es una estimación que afina a medida que se abren capítulos. Si aún no se puede (sin capítulo medido), se enseña la posición, como antes.
- **Tests:** el EPUB de prueba fija la letra en píxeles (11 px y títulos de 22 px). La interfaz de escritorio y la del móvil comprueban que el texto sale a 16 px y los títulos a 32 px, que A+ y A− lo cambian y que se cuentan páginas de pantalla.

### D-133 · La base de datos entera, solo cuando compensa (v0.20.3)

Tras leer unas páginas, el usuario vio «subiendo · 288 MB de 301 MB». Con la 0.20.1 los cambios ya eran pequeños, pero la base de datos entera (301 MB en su bóveda, sobre todo por el histórico de Meta) se seguía subiendo por dos caminos:

1. **Instantánea por antigüedad.** `maybeCompact` hacía una instantánea nueva si la última tenía más de 7 días y había 10 paquetes. La de la bóveda era del paso a la 0.19 (más de una semana), así que unas pocas páginas leídas la disparaban. Podía hacerlo cualquier equipo, también el móvil y con datos móviles.
2. **Copias automáticas en la nube.** Cada 3 días, cada equipo (la fecha de la última es de cada uno) subía su copia, que es la base de datos entera. También el móvil, con datos o sin ellos.

Reproducido en `tests/unit/sync-measure.test.ts`: con el código anterior, leer una página 10 días después subía la base de datos entera (5,4 MB en el test); ahora, menos de 50 KB.

- **Instantáneas solo cuando compensan:**
  - Los paquetes de la época tienen que pesar ya la mitad que la última instantánea (y al menos 32 MB), o ser más de 2.000.
  - Nunca por antigüedad. Con paquetes pequeños, rehacerla no ahorra nada a nadie: un equipo nuevo baja la instantánea más unos pocos paquetes.
  - Solo el ordenador (`compact: false` en el móvil) y nunca con datos móviles (el portátil con el móvil de punto de acceso; si no se sabe, se supone que sí).
  - El tamaño de los paquetes sale del mismo listado de Drive (campo `size`, comprobado en la documentación de Drive API v3: «Size in bytes of blobs», como texto). El de la instantánea va en `sync.json` (`snapshot.size`, opcional para las anteriores); si falta, se lista su carpeta.
- **Instantánea compacta:** se hace con `VACUUM INTO` en la carpeta temporal de la bóveda. Sale cifrada con la misma clave (comprobado con SQLite3MultipleCiphers del ordenador y del móvil: sin clave no se abre) y sin el hueco de lo borrado, que antes también se subía.
- **Copias de seguridad:**
  - Las automáticas y las manuales se quedan en el equipo.
  - A la nube, solo con «Subir también las copias a la nube» (`backups.config.cloud`, desactivado de serie) y nunca con datos móviles.
  - La nube ya guarda la bóveda entera (instantánea y cambios) y se puede traer a un equipo nuevo. Las copias que ya estaban en la nube siguen ahí y se pueden restaurar.
- **El progreso dice qué sube:** «subiendo · la base de datos entera · …» o «subiendo · un archivo · …», para distinguir una instantánea de un libro grande.
- **Tests:**
  - una semana después, leer en los dos equipos no sube la base de datos;
  - cuando compensa, el ordenador sube una instantánea compacta y cifrada, pero no con datos móviles, y el móvil nunca;
  - un equipo se pone al día desde ella;
  - las copias no van a la nube salvo que se pida (unidad y e2e).

### D-134 · Todo cabe en un móvil de 360 px y los PDF se ven en el visor (v0.20.4)

El usuario abrió en el móvil el menú ⋯ de un libro, tocó su archivo y no pudo pulsar «Guardar una copia» porque se salía de la pantalla. Además, la herramienta de PDF «no funcionaba bien»: el visor de archivos decía que los PDF no tenían vista previa.

- **Cómo se buscó:** un recorrido nuevo de la interfaz del móvil (`tests/e2e-mobile/pantallas.spec.ts`) a 360 px de ancho, el móvil estrecho habitual. Abre cada sección, la ficha nueva de cada colección, la ficha de un libro y el visor de su archivo, los dos lectores y los diálogos de Ajustes e Inicio. Apunta todo lo visible que se sale de la pantalla o del margen de la página, salvo dentro de algo que se desplaza a lo ancho; una capa fija dentro de algo que se desplaza (un diálogo en la ficha) sí tiene que caber. Con el código anterior falla en el visor de archivos.
- **Arreglos:**
  - **Visor de archivos:** el nombre largo no se encogía (`min-width: 0`) y empujaba «Guardar una copia» y la × fuera de la pantalla. En el móvil va a pantalla completa, con el nombre y la × arriba y el tamaño y el botón debajo.
  - **PDF en el visor:** se ven página a página con el visor del lector (pdf.js en continuo, cargado solo al abrir un PDF). Si no se puede abrir, se dice y queda «Guardar una copia».
  - **Cabecera de la ficha:** en el brief (+ Tarea, Duplicar, Como plantilla, Enviar a la papelera y ×) los botones se partían en tres líneas y la × quedaba fuera. En el móvil, arriba el tipo y la ×; debajo, los botones, que saltan de línea si no caben.
  - **Pestañas de la ficha (Detalles, Historial, Versiones):** la rejilla de la ficha aplastaba a cero, o montaba sobre el primer campo, las filas que se desplazan a lo ancho. Ahora cada fila lleva su alto entero (`grid-auto-rows: max-content`).
  - **Rejillas que no cabían en 360 px:**
    - las celdas de Inicio, con las cifras clave al personalizar, y el cuerpo de Ajustes, con el editor de temas, se ensanchaban con su contenido: ahora tienen una columna `minmax(0, 1fr)`;
    - el formulario de colección nueva va campo a campo;
    - las rejillas de columnas de 200 px o más usan `minmax(min(N, 100%), 1fr)`: en pantallas anchas, igual que antes; en las estrechas, una columna del ancho que haya.
  - **Tabla de Facturación vacía:** el aviso se cortaba por la derecha. Ahora se queda a la vista y en varias líneas.
- **Tests:**
  - el recorrido de 360 px;
  - en escritorio, que el PDF de un libro se ve en el visor de archivos.
  - En la prueba de libros del móvil, los manejadores del EPUB hostil que la CSP del lector bloquea ya no cuentan como error de consola: los Chromium nuevos lo avisan desde el marco del lector, y que no queden en la página ya se comprueba aparte.

### D-135 · Formato clásico por defecto en el lector y el visor de archivos sin nada cortado (v0.20.5)

El usuario enseñó una página de un libro con el aspecto de uno impreso (letra tipo Times, negro sobre blanco, justificado, una sola página) y pidió que fuera el formato por defecto del lector, sin dos páginas una al lado de otra, y que el de entonces quedara en los ajustes. Además, en el móvil, al abrir el archivo de un libro desde ⋯, el texto salía cortado y no aparecía «Guardar una copia».

- **Formato clásico por defecto:**
  - tema «Papel», letra «Clásica», interlineado 1,4, justificado y una sola página (`spread: false`);
  - la letra es **Tinos** (licencia OFL, de Fontsource, con las mismas medidas que Times). Va dentro de la app como las otras tres (D-124), porque Android no trae ninguna del estilo de Times y una del sistema se vería distinta en cada equipo. Se carga solo al usarla: unos 400 KB (juego latino, normal, cursiva y negrita);
  - las líneas miden unas 34 veces la letra (`max-inline-size` del paginador, antes 720 px fijos), unas 75-80 letras como en un libro, y crecen al subir el tamaño.
- **«Formato» en Apariencia:** dos opciones de un toque, «Clásico» y «El de antes» (los colores de la app, la letra del libro, interlineado 1,5 y dos páginas si caben). Cada ajuste se sigue cambiando por separado; si no coincide con ninguno, no se marca ninguno.
- **Preferencias ya guardadas:** llevan ahora una versión (`v: 2`). Las de antes no la tienen y tenían el formato anterior de serie, así que al leerlas pasan al clásico y conservan lo demás (tamaño, márgenes, atenuar…). No se reescriben al leerlas: se guardan al cambiar cualquier ajuste. Quien elija «El de antes» se queda con él.
- **Visor de archivos:** su rejilla no tenía columnas, así que la columna crecía hasta el nombre más largo (de una línea) y el visor pasaba del ancho de la pantalla: con un EPUB, sin vista previa, se veía el aviso cortado y «Guardar una copia» y la × quedaban fuera. En la 0.20.4 no se vio porque el recorrido de 360 px solo abría un PDF de nombre más corto. Ahora la columna es `minmax(0, 1fr)`, y en el móvil el nombre se muestra entero en varias líneas.
- **Título de la ficha:** era un campo de una línea y un título largo se cortaba. Ahora es un área de texto que crece con su contenido (con Intro se confirma, como antes, y no admite saltos de línea).
- **Tests:**
  - unidad: los valores por defecto, los dos formatos y el paso de las preferencias antiguas;
  - escritorio: el EPUB se abre con una sola columna y la letra clásica, y «El de antes» pone dos;
  - móvil: la ficha de un EPUB de nombre largo muestra el título entero y el visor, el nombre entero y «Guardar una copia» dentro de la pantalla.

### D-136 · Rediseño: fuera el media buying (v0.21.0)

El usuario ya no se dedica tanto al media buying y usa la app sobre todo para leer. Pidió una app «sin tanto relleno»: quitar Meta, clientes y todo lo que colgaba de ellos, mejorar el lector al máximo y añadir finanzas; dejar notas, tareas y contactos, y borrar los datos antiguos («los contactos no los toques»).

- **Tres versiones, en este orden:** limpieza (0.21), lector (0.22) y finanzas (0.23). Cada una se puede usar por sí sola.
- **Qué se quita:** Meta (conexión, campañas, métricas), análisis y alertas, clientes, briefs, creatividades, tests A/B, facturas, gastos, horas y cronómetro, documentos, informes en PDF, Gmail y plantillas de correo, herramientas de imagen, vídeo y PDF, versiones de registros y el perfil tipo GitHub. Con ellos se van ECharts, FFmpeg, libheif, utif2 y simple-icons. pdf-lib queda solo para los tests.
- **Qué se queda:** motor de datos, colecciones, biblioteca y lector, tareas, notas, contactos, temas, sincronización, copias y actualizaciones.
- **Migración 0010:**
  - la copia automática de siempre se hace antes de tocar nada;
  - borra los registros de esas entidades (también los de la papelera), sus campos, vistas, historial, vínculos y búsqueda, los ajustes de esos módulos (con los tokens de Meta y Gmail) y las tablas de Meta;
  - **contactos:** el cliente enlazado pasa a «Empresa», un campo de texto con su nombre. El id del campo es el que daría la siembra de serie, así dos equipos que se actualizan a la vez acaban con lo mismo;
  - en lo que se queda, también borra los campos que enlazaban con lo quitado y los resúmenes que los usaban.
- **El archivo encoge:** SQLite no devuelve al disco el sitio de lo borrado. Tras una migración, si más de la cuarta parte (y al menos 8 MB) queda libre, se hace un `VACUUM`. Si falla por falta de sitio, la bóveda funciona igual.
- **Sincronización:**
  - cada equipo migra lo suyo; no viaja nada, porque la migración es igual en todos;
  - un equipo sin actualizar rechaza los paquetes nuevos y pide actualizar, como ya hacía. Lo que mande él de clientes, briefs o ajustes de Meta no entra, para que no vuelvan a aparecer;
  - la instantánea de la nube era la base de datos con el histórico de Meta: si es de un esquema anterior, el ordenador sube una nueva y ligera sin esperar a que «compense» (D-133);
  - los archivos que ya no usa nada (creatividades, miniaturas de anuncios) se borraban del equipo, pero no de la nube. Ahora se apuntan al borrarlos y el ordenador los quita, 200 por sincronización, comprobando antes que nada los usa. Solo se suben los archivos que la base de datos conoce.
- **`fx_rates` se queda vacía:** los tipos de cambio del BCE hacen falta en finanzas.
- **Nombre e identificadores:** el nombre se elegirá aparte. `cc.yellowmellow.crm` y el nombre del paquete no cambian, para poder actualizar encima.
- **Tests:** la migración con una bóveda como las de la 0.20 (contactos con y sin cliente, papelera, 15.000 filas de Meta), que el archivo y la instantánea encogen, que lo retirado no vuelve desde otro equipo y que los archivos sobrantes desaparecen de la nube.

### D-137 · El lector, a fondo (v0.22.0)

Segunda parte del rediseño (D-136). De las ideas propuestas, el usuario descartó subrayados, notas, diccionario, repaso de frases y el tema de noche por hora («tengo buena memoria»). Lee EPUB y PDF por igual, en el móvil y en el ordenador, y lo que pidió fue más personalización.

- **Seguir leyendo al abrir:** al desbloquear se abre el último libro sin terminar si se ha tocado en los últimos 14 días. Una vez por apertura; no al recargar la ventana (cambio de idioma).
- **Buscar:** búsqueda propia (`text-search.ts`) en lugar de la de foliate-js. La suya compara letra a letra con `Intl.Collator` y en un libro largo tarda mucho en un móvil. La nuestra quita tildes y mayúsculas, junta espacios y salta guiones opcionales, y busca de una vez; sirve igual para los capítulos del ebook y las páginas del PDF. Como mucho 300 resultados.
- **Notas al pie:** el marco del lector manda solo el texto de la nota y la app lo pinta. Así no entra HTML del libro en la interfaz. Si el enlace no lleva a una nota corta (un título, una sección, más de 6.000 letras), se sigue como cualquier otro.
- **Volver:** se guarda la posición antes de cada salto (hasta 10) y el botón se va a las ocho páginas pasadas. Saltar al final ya no pregunta si has terminado el libro.
- **Voz:** en el escritorio, `speechSynthesis` y solo con voces locales: las que van por internet mandarían el texto del libro a un servidor. En Linux hace falta speech-dispatcher. En Android la WebView no tiene voz, así que la app usa el motor de voz del sistema (`Voice.java`). Va por frases de hasta 220 letras, para poder parar al momento y porque hay voces que se callan con textos largos.
- **Las barras ya no tapan el texto en el ordenador:** antes iban encima del libro. Ahora tienen su sitio y, al ocultarlas, el libro ocupa toda la ventana. En el móvil siguen encima, porque se ocultan al pasar página.
- **Reabrir enseguida:** el lector partía de la posición que tenía la biblioteca en pantalla, que podía ser de antes de la última página (un test del CI falló por eso en main). Ahora espera a que termine de guardarse y se la pide al motor.
- **Personalización:** las preferencias nuevas tienen valor por defecto, así que las guardadas siguen valiendo sin migrar. «El mío» es una copia de la apariencia (no de cómo se maneja el lector) dentro de las propias preferencias. Al elegir un fondo propio con el que el texto no se leería, el color del texto cambia a claro u oscuro.
- **`color-scheme` del marco:** tiene que ser el mismo que el de los capítulos; si no, Chromium les pone un fondo opaco y con un fondo de color se veía un recuadro.
- **Letra nueva:** EB Garamond (OFL), dentro de la app como las demás.
- **Serie y número:** campos nuevos del libro, leídos del EPUB (`belongs-to-collection` o los de Calibre).
- **Tests:** búsqueda, frases, «El mío» y estantería en unidad; en el escritorio, buscar, saltar y volver, notas, voz (con una de mentira y sin ninguna), colores propios y abrir la app en el libro.

### D-138 · Finanzas (v0.23.0)

Tercera parte del rediseño (D-136). El usuario quiere un aviso cada mes para apuntar lo ingresado y lo gastado, con su historial. Trabaja con una LLC y ahora ahorra para montar su propia tienda; el colchón y la inversión son «a futuro».

- **Tabla propia, no el motor de datos:** los campos numéricos del motor son de coma flotante y aquí los importes van en céntimos enteros. Los totales nunca se guardan: salen siempre de los movimientos.
- **El ahorro es un movimiento** («apartar» o «sacar del ahorro»), no un gasto: así «lo que queda» y «lo ahorrado» cuadran sin cuentas bancarias, que nadie ha pedido.
- **Personal o LLC** es un dato de cada movimiento. No se calculan impuestos: con una LLC dependen de cada caso, y eso queda para la fase 19 con fuentes oficiales.
- **Aviso:** del mes anterior, desde el día elegido, y solo a partir de que se entra por primera vez en Finanzas (si no, avisaría de meses en los que no se usaba). Como los demás, el del sistema no lleva importes ni nombres (D-107).
- **Los fijos no se añaden solos:** la app propone y el usuario pulsa. Su id en cada mes es siempre el mismo, así dos equipos no los duplican al sincronizar.
- **Tipos de cambio:** los del BCE (D-056; comprobado hoy que el archivo sigue igual). Solo se guardan los de las monedas que se usan, para no sincronizar miles de filas. Vale el último publicado en los 7 días anteriores; si no lo hay, el importe se ve y no se suma.
- **Gráfica en SVG propio:** son 24 barras; no compensa una librería.
- **El documento de finanzas del usuario no se sube al repositorio:** es público y tenía datos personales.
- **Tests:** sumas en céntimos, dueños, fijos en meses cortos, aviso, tipos de cambio con y sin red, CSV y la pantalla entera.
- **Una sola entrega:** la 0.21 no llegó a publicarse (el fallo de arriba) y la 0.22 iba detrás; las tres salen juntas en la 0.23.0.

### D-139 · Noticias marcadas según la escuela austriaca (v0.24.0)

El usuario pide una lista de noticias de bolsa, oro y parecidos, por novedad, con el peligro marcado según la escuela austriaca («si el gobierno empieza a bajar el tipo de interés de forma artificial, que salga en rojo»).

- **Reglas propias, no una IA:** una IA de pago rompe el «cero costes» y una local no cabe en el móvil. Las reglas son rápidas, funcionan sin conexión, se prueban con tests y explican su motivo. A cambio pueden equivocarse, y la pantalla lo dice.
- **La marca se calcula al leer,** no se guarda: mejorar una regla vale también para las noticias que ya estaban.
- **Notas oficiales:** «Federal Reserve issues FOMC statement» y «Monetary policy decisions» no dicen qué se ha decidido, así que se abre la nota, solo en la web del propio banco, y se busca «decided to lower / raise / maintain». Comprobado con las de la Fed de septiembre de 2025 (baja), octubre de 2026 (mantiene) y diciembre de 2026 (sube), y las del BCE de junio de 2025 (baja) y diciembre de 2026 (sube). El de Inglaterra lo pone en el titular.
- **Subir los tipos va en ámbar, no en verde:** frena el crédito artificial, pero saca a la luz las malas inversiones y puede haber caídas.
- **Fuentes:** comprobadas el 27/12/2026. Fuera: mises.org, Libre Mercado, elEconomista, CNBC y SchiffGold, que rechazan a los lectores automáticos (403); Mises Hispano y Oro y Finanzas, sin noticias desde hace años. Cinco Días queda pendiente: la red del entorno de desarrollo bloquea `feeds.elpais.com` y no se ha podido probar desde la app.
- **Tabla `news_items` fuera de la sincronización:** cada equipo baja los titulares; subirlos a Drive sería gastar datos en algo público.
- **Sin `\p{…}` en el motor:** el Node de Android no trae ICU y no arrancaría. Un test nuevo lo vigila.
- **Lectura del RSS:** solo se buscan `<item>` con titular, enlace https y fecha; no se interpreta el XML (ni DTD ni entidades externas).

### D-140 · La app se llama Mellow Reader (v0.24.0)

Lo elige el usuario: ya no es un CRM.

- **Cambia lo que se ve:** ventana, menú, accesos directos, nombre en Android, textos y nombre de los instaladores (`Mellow-Reader-…`). Las versiones ya instaladas encuentran la nueva porque buscan el archivo por su final, no por el nombre.
- **No cambia lo interno:** `cc.yellowmellow.crm`, el paquete `crm-mellow` y su comando, la carpeta de configuración `CRM-Mellow`, el formato de la bóveda, las claves derivadas, la carpeta de Drive («CRM Mellow · …») y el repositorio. Cambiarlo instalaría una segunda app o dejaría de encontrar los datos.

### D-141 · Aviso cuando sale una noticia de peligro (v0.24.1)

Lo pide el usuario: un aviso del sistema con el titular cuando salga algo en rojo, que se pueda apagar.

- **Cada 10 minutos,** con la app abierta y la bóveda desbloqueada, y solo si el aviso está encendido. Los titulares se guardan en la base cifrada, así que con la bóveda bloqueada no se mira nada.
- **En segundo plano solo bancos centrales y prensa:** los artículos de opinión no son noticia y sus canales son los que más pesan.
- **Sin repetir:** solo noticias de las últimas 24 horas que no se conocían, y el mismo motivo contado por varios medios avisa una vez cada 12 horas. La nota oficial avisa siempre. Si salen varias a la vez, van en un solo aviso.
- **Lo que solo se comenta no avisa,** igual que no se pinta en rojo.
- **El titular sale en el aviso:** es público. La regla de D-107 (nada del usuario fuera de la bóveda) sigue igual.

### D-142 · Política y escuela austriaca en Noticias (v0.25.0)

El usuario pide movimientos políticos que puedan afectar a la economía (Cataluña, España, Europa y el mundo) y novedades del anarcocapitalismo y la escuela austriaca, con charlas en Barcelona y libros nuevos.

- **Tres pestañas** en vez de una lista: mezclarlo todo taparía las bajadas de tipos.
- **Política, solo si toca el bolsillo:** el titular tiene que hablar de elecciones, impuestos, presupuestos, decretos, vivienda, etc. El ámbito sale de los nombres del titular y, si no hay, del medio. Lo que cuenta su efecto en los mercados va a Economía.
- **Las reglas entienden también catalán.**
- **La escuela austriaca no lleva marcas de peligro:** son opiniones, charlas y libros, no hechos.
- **Instituto Mises:** su web rechaza a los lectores automáticos; se usa el RSS oficial de su canal de YouTube.
- **Libros:** Open Library, gratis y sin clave, en una sola consulta por los autores de `BOOK_AUTHORS`. Solo da el año. Google Books responde que no quedan consultas sin clave. Se comprueba el nombre exacto del autor para no colar a otros parecidos.
- **Charlas en Barcelona:** no hay una fuente automática. La agenda cultural de la Generalitat (datos abiertos) solo tenía 3 conferencias en Barcelona para todo 2027, ninguna de economía, y el RSS de eventos del Juan de Mariana está vacío. Se señalan las que anuncian los institutos y se dejan los enlaces a las agendas.
- **Menos datos:** cada canal se pide con su `ETag` y, si no ha cambiado, no se baja otra vez. En segundo plano solo se miran los bancos centrales, Investing.com, Expansión y Ara.
- **Fuera:** Hoppe, Property and Freedom Society y Stephan Kinsella, cuyos canales pesan de 1 a 16 MB. La red del entorno de desarrollo bloquea La Vanguardia, Europa Press, El Confidencial, Politico, BBC y DW, así que no se han podido probar.

### D-143 · Noticias a tu manera (v0.26.0)

De la lista de ideas, el usuario elige corregir marcas, guardar noticias, seguir temas, comparar medios, fichas de autor, el resumen de la mañana y apuntar charlas. Pide además que los titulares caduquen a los 30 días y poder elegirlo.

- **Guardadas en su propia tabla (`saved_news`):** `news_items` no se sincroniza y caduca; lo que guarda el usuario es suyo y sí viaja.
- **Marcas por palabras,** no por regla: «tope a los alquileres → informativa» se entiende y se deshace sin sorpresas. La app propone las palabras que hicieron saltar la regla. Las notas de la Fed y el BCE se titulan todas igual, así que esas solo se cambian una a una.
- **Temas seguidos hasta un año,** aunque lo demás caduque antes: si no, no habría historia que ver.
- **Agrupar historias** es prudente: titulares de medios distintos, de menos de dos días y con casi todas las palabras en común. Mejor dejar dos sueltas que juntar dos cosas distintas.
- **El resumen de la mañana es una tarjeta de Inicio,** no otro aviso: los avisos quedan para lo rojo.
- **Fecha de las charlas a mano:** los canales no la traen y el titular casi nunca.

### D-144 · Repaso automático del aspecto (v0.26.0)

El usuario pide comprobar varias veces la interfaz en el ordenador y en su móvil (Google Pixel 9).

- `tests/e2e/aspecto.spec.ts` recorre todas las pantallas a 960×600 (la ventana más pequeña), 1280×820 y 1920×1080; `tests/e2e-mobile/pixel9.spec.ts`, las del móvil a 412×923 con densidad 2,625. Buscan lo que se sale, se pisa, se corta o es demasiado pequeño para el dedo, con noticias falsas y largas (`tests/support/fake-news.ts`).
- Encontraron y se arreglaron: «Nueva colección» se salía en ventanas pequeñas, enlaces con otra letra, botones partidos en dos líneas, los meses de la gráfica ilegibles en el móvil y el texto antiguo de la bienvenida.

### D-145 · Extractos del banco y suscripciones (v0.27.0)

- **CSV de cualquier banco sin una lista de bancos:** se deduce el separador, dónde empieza la tabla y qué es cada columna, por su nombre (español, catalán e inglés) y por lo que contiene. Día o mes primero lo decide cualquier fecha con un número mayor que 12. Si falla, se cambian las columnas a mano. Los extractos de los tests son inventados.
- **La app propone y el usuario confirma:** nada se añade sin marcarlo.
- **Sin duplicar:** el id sale del día, importe, moneda, concepto y del número de orden si hay varios iguales, así que el mismo extracto da los mismos ids. Lo que coincide en día e importe con algo apuntado a mano sale sin marcar.
- **Categorías:** la que más has puesto a ese comercio; si no, unas palabras corrientes. Todo en el equipo.
- **Solo CSV:** leer Excel pediría una librería grande. Los bancos dejan elegir CSV.
- **Suscripciones en su propia tabla,** no como «fijos»: no todas son mensuales y tienen aviso. El aviso del sistema no dice cuál (D-107).

### D-146 · Mercados e inflación (v0.27.0)

- **Fuentes comprobadas el 28/12/2026.** La serie del INE `IPC251852` terminó en diciembre de 2025 con el cambio de base; se usa Eurostat (`prc_hicp_minr`, índice 2025 = 100), que además trae la zona euro. FRED y LBMA no responden a la app.
- **Oro:** gold-api.com, gratis y sin clave, da el precio pero no la historia; el primer año sale de PAX Gold (un token que vale una onza) y desde entonces se guarda el de cada día. **La plata** empieza su gráfica el primer día.
- **Criptomonedas de Kraken:** más de 400 en euros, sin clave. Solo se bajan las favoritas.
- **Marcas de la temperatura:** bajar los tipos, peligro; subirlos, atención; inflación por encima del 2 %, atención, y desde el 4 %, peligro.
- **Poder de compra:** cada mes apartado se compara con los precios del último dato; lo que se saca se descuenta de lo más antiguo. De los meses sin dato no se inventa nada.
- **`market_data` no se sincroniza:** es público y cada equipo lo baja.

### D-147 · Buscar en todos los libros (v0.28.0)

- **El texto se saca una vez** en el mismo marco aislado del lector (los PDF, con pdf.js) y se guarda en `text/` de la bóveda, comprimido y cifrado como los archivos.
- **Fuera de la base de datos:** cada instantánea de la sincronización y cada copia de seguridad lleva la base entera, y el texto de una biblioteca las haría enormes. No se sincroniza ni se copia: cada equipo lo rehace.
- **Sin índice:** se recorre el texto de cada libro, de uno en uno. Un índice de palabras no encontraría frases ni trozos y ocuparía otro tanto.
- **Sin `\p{…}`:** el Node de Android no trae esas tablas; las tildes se quitan con una lista.
- **Mirar no es leer:** abrir un resultado no cambia la página guardada ni el estado del libro hasta que se pasan unas páginas.
- Un PDF escaneado o un libro que no se puede leer se guarda vacío, para no intentarlo cada vez.

### D-148 · Curiosidades de lectura (v0.28.0)

El usuario las quiere «en un sitio relativamente oculto, que no sea una función principal»: un enlace pequeño al final de la Biblioteca. Salen de los ratos de lectura que ya se guardaban. El ritmo no se da con menos de media hora leída.

### D-149 · Resumen de la semana (v0.28.0)

- **Tarjeta «Tu semana» en Inicio,** solo el domingo (la que acaba) y el lunes (la anterior): el resto de la semana no ocupa sitio. Se quita como las demás.
- **Un aviso el domingo desde las 18:00,** sin ningún dato (D-107), y solo si hay algo que contar.
- **Tareas hechas:** las que están hechas y se tocaron por última vez esa semana; no se guarda cuándo se marcó cada una.

### D-150 · Horas por libro y qué cuenta para la media (v0.28.1)

Lo pide el usuario: ver el tiempo dedicado a un libro y poder dejar fuera de la media los que no ha leído de verdad.

- **El tiempo sale en la portada y en Curiosidades,** desde los ratos de lectura ya guardados.
- **La media de páginas por hora sale solo de los libros de la lista que cuentan,** así se puede comprobar. Un libro borrado deja de contar para la media; sus horas siguen en el total.
- **Solo afecta a la media:** el total de horas, la racha y lo que queda de cada libro no cambian.
- **Mirar un resultado de búsqueda** contaba los recolocados del lector como páginas pasadas: a veces movía la página guardada (0.28.0). Ahora hacen falta tres páginas con un rato en cada una, y hasta entonces no se apunta ni la página ni el rato.
- **Un ajuste por libro** (`books.fueraDeMedia.<id>`), y no una lista: lo cambiado en dos equipos a la vez se junta.

### D-151 · Velocidad de lectura en palabras por minuto (v0.28.2)

El usuario vio ritmos demasiado altos y propuso medir en palabras por minuto. `reading_sessions.pages` cuenta cambios de posición (pantallas, volver atrás, saltos, recolocados), no páginas.

- **Lo leído es lo que se avanza en cada rato × las palabras (o páginas) del libro.** Los ratos ya guardan de dónde a dónde se fue, así que lo pasado se corrige solo.
- **Las palabras** se cuentan en el mismo texto que se saca para buscar (D-147); si falta, se saca al abrir Curiosidades. Un PDF escaneado (sin texto o con menos de 40 palabras por página) solo da páginas.
- **Las páginas** son las del PDF; en los demás libros, de 300 palabras. Sin datos no se da ritmo.
- **Saltos:** como mucho 3 páginas por cada cambio de posición.

### D-152 · Diccionario en el lector (v0.29.0)

El usuario pide un modo «selección» para tocar una palabra y ver su definición, sobre todo en inglés, con una base sin conexión y búsqueda en internet si no está.

- **Un modo, y no una pulsación larga:** en el lector, tocar pasa página. Con el modo activado, tocar elige; deslizar y las flechas siguen pasando página.
- **Sin conexión, Open English WordNet 2024** (CC BY 4.0): 88.000 palabras sueltas. `scripts/generar-diccionario.mjs` lo parte en 174 archivos de unos 100 KB en orden alfabético, así que cada búsqueda lee uno. Añade unos 5,6 MB a la descarga. El resultado va en el repositorio: compilar no depende de una web.
- **Las formas irregulares** vienen en WordNet; las regulares (walked, boxes) se deducen.
- **En internet, FreeDictionaryAPI.com:** gratis, sin clave, 1.000 consultas por hora y datos de Wiktionary (CC BY-SA 4.0), con traducciones. Wiktionary directamente rechaza las peticiones del entorno de desarrollo, así que no se ha podido probar.
- **Privacidad:** solo viaja la palabra, desde el motor; no se guarda en ningún sitio. Se puede apagar.
- **Español solo en internet** y con las definiciones en inglés, que es lo que da esa fuente. No se ha encontrado una base española libre y pequeña.
- **PDF:** el texto y su sitio los da pdf.js; la letra tocada se calcula en proporción con una parecida. En los escaneados no hay texto que elegir y se avisa.
