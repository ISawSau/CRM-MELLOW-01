# Especificación de la app personal

Versión 0.28 · 28 de diciembre de 2026

Este documento recoge todas las decisiones de diseño tomadas antes de escribir código. Es la referencia para construir el proyecto fase a fase. Lo que aparece marcado como **verificar** depende de APIs o normativa externa que cambian con el tiempo y debe comprobarse en la documentación oficial antes de implementarlo.

---

## 1. Visión y principios

Una app personal de escritorio y Android para leer y llevar el día a día: biblioteca y lector de libros, tareas, notas, contactos y finanzas.

Hasta la 0.20 era un CRM de media buying (clientes, campañas de Meta, briefs, creatividades, facturación, informes y Gmail). El usuario dejó de usarla para eso y pidió quitarlo todo (0.21, D-136). Lo primero ahora es leer bien; lo demás, sin relleno.

Principios que guían cualquier decisión:

1. **Un solo usuario.** No hay cuentas, roles ni permisos multiusuario.
2. **Local-first.** La app funciona sin internet; internet solo se usa para sincronizar, mirar si hay versión nueva y bajar tipos de cambio.
3. **Gratis.** Ningún componente puede requerir pago.
4. **Portable.** Todos los datos viven en una sola carpeta (la bóveda). Llevar esa carpeta a otro ordenador es llevarse la app entera.
5. **Igual en Windows y Linux.** Mismo aspecto, mismas funciones, mismo rendimiento.
6. **Personalizable desde la interfaz.** El lector, los temas, los campos, las etiquetas, los estados y las vistas se configuran sin tocar código.
7. **Fácil de editar.** Añadir, modificar y borrar cualquier cosa debe ser inmediato: edición en línea, deshacer, papelera.
8. **Construcción lenta y sólida.** Primero la base, luego cada módulo completo antes del siguiente.

### Fuera de alcance (por decisión explícita)

- Colaboradores o acceso de terceros.
- Automatizaciones que actúen solas: la app propone o avisa, y el usuario decide.
- Media buying, clientes, facturación, informes, Gmail y herramientas de vídeo, imagen y PDF (D-136).
- En el lector: subrayados, notas al margen, diccionario, repaso de frases y cambio de tema por hora (descartados por el usuario).
- En las finanzas: conectarse a bancos o brókers, ejecutar órdenes, recomendar productos y presentar impuestos.

---

## 2. Decisiones técnicas

| Capa | Elección | Motivo |
|---|---|---|
| Contenedor de escritorio | Electron + electron-builder | Usa el mismo Chromium en Windows y Linux, así que la app se ve y se comporta igual en ambos. Todo el proyecto en un solo lenguaje. |
| Instaladores | NSIS (Windows); paquete pacman y AppImage (Linux, el sistema del usuario es Arch); APK firmado (Android) | Formatos estándar, gratuitos. El paquete pacman se instala con `sudo pacman -U`; el AppImage funciona sin instalar; el APK se instala desde Releases. |
| Móvil (Android, GrapheneOS) | WebView con la misma interfaz + el mismo motor en Node con nodejs-mobile, servidor local con secreto de sesión | Reutiliza todo el código de escritorio en lugar de reescribirlo; mismo cifrado de la base de datos (D-101). |
| Interfaz | React + TypeScript + Vite (electron-vite) | Ecosistema enorme y bien documentado. |
| Tablas | Tabla propia + TanStack Virtual (solo se pintan las filas visibles) | Tablas con miles de filas y columnas configurables. Filtros y orden los hace el motor de datos (D-028). |
| Estado de datos en la UI | TanStack Query sobre IPC | Caché y recarga sencillas. |
| Kanban | dnd-kit | Arrastrar y soltar accesible. |
| Calendario | Componente propio (vista mensual, semana de lunes a domingo) | Vista calendario de tareas. FullCalendar inyecta estilos que la CSP bloquea (D-029). |
| Gráficas | SVG propio | Son pocas y sencillas: no compensa una librería. |
| Base de datos | SQLite con cifrado compatible con SQLCipher (better-sqlite3-multiple-ciphers, instalado con el alias `better-sqlite3`) | Un archivo, rápido, sin servidor, cifrado completo. |
| ORM y migraciones | Drizzle ORM | Tipado, ligero, migraciones versionadas. |
| Búsqueda global | SQLite FTS5 | Búsqueda instantánea en toda la app sin dependencias externas. |
| Derivación de clave | Argon2id (hash-wasm; el Node de Electron no lo incluye) | Estándar actual para derivar claves a partir de contraseñas. |
| Cifrado de archivos | AES-256-GCM por bloques (crypto de Node) | Cifra los libros y archivos de la bóveda sin cargar archivos enteros en memoria. |
| Fechas y zonas | date-fns + @date-fns/tz, locale es | Formato español y la zona horaria del perfil. |
| Recurrencias | Cálculo propio sobre fechas de calendario (diaria, semanal en días concretos, mensual, anual, cada N) | Tareas recurrentes; sin dependencia (D-041). |
| Fórmulas | Parser propio, sin dependencias, con funciones en español (SI, Y, O, REDONDEAR…) | Campos calculados sin riesgo de ejecutar código (D-027). |
| Texto con formato | Tiptap (ProseMirror), sin estilos inyectados | Notas y descripciones con formato; enlaces solo https y mailto (D-030). |
| Imágenes y vídeo | Miniaturas con el canvas de Chromium | Sin dependencias nativas (D-046). |
| Ebooks | foliate-js en un marco aislado | EPUB, MOBI, AZW3, FB2 y CBZ sin ejecutar nada del libro (D-123). |
| PDF | pdf.js | Lector y visor, sin ejecutar el JavaScript de los PDF. |
| Tipos de cambio | Tasas de referencia del BCE descargadas de sus XML oficiales (diario, 90 días e histórico), gratis y sin clave (D-056). | Conversión de divisas sin coste y desde la fuente. |
| Tests | Vitest (lógica) + Playwright para Electron (interfaz) | |
| CI de builds | GitHub Actions, gratis al ser el repositorio público (D-113) | Compilar en Windows y Linux reales, necesario por los módulos nativos (SQLite). |

Arquitectura de procesos: el proceso principal de Electron es el único que toca la base de datos, los archivos y las APIs externas. El renderer (la interfaz) se comunica con él mediante IPC tipado. Las sincronizaciones largas usan E/S asíncrona y escriben por trozos en transacciones cortas para no congelar la interfaz; si algún día no basta, se moverán a un utility process (D-057).

---

## 3. La bóveda (carpeta de datos portable)

Todo lo que el usuario crea vive en una carpeta. La app instalada no guarda datos propios salvo un pequeño archivo de configuración con la ruta de la última bóveda abierta.

```
MiCRM-Boveda/
  vault.json        identificador de la bóveda, versión de esquema, parámetros de Argon2 y ranuras de clave cifradas
  crm.db            base de datos SQLite cifrada
  files/            archivos del usuario, nombrados por hash de contenido y cifrados
    ab/abcdef1234...
  thumbs/           miniaturas cifradas
  text/             texto de los libros para buscar, cifrado (no se sincroniza, D-147)
  backups/          copias locales automáticas (crm.db + vault.json del momento)
  .lock             equipo y hora de apertura, con latido mientras está desbloqueada
```

Comportamiento:

- En el primer arranque la app pregunta si crear una bóveda nueva o abrir una existente. Ajustes permite abrir otra o mover la actual.
- Al desbloquear, la app crea `.lock` con el nombre del equipo y la hora, y actualiza un latido cada 30 s. Si ya existe un lock reciente de otro equipo (latido de menos de 2 minutos), avisa de que la bóveda puede estar abierta en otro sitio y permite forzar la apertura. Un lock sin latido se considera abandonado.
- Al cerrar, la app hace un checkpoint del WAL para que `crm.db` quede como un único archivo consistente, sin archivos `-wal` ni `-shm` sueltos, y borra el lock.
- Los archivos se guardan por hash: si subes la misma imagen dos veces, ocupa una sola vez.
- `vault.json` guarda la versión de esquema. Una versión antigua de la app se niega a abrir una bóveda con esquema más nuevo, para evitar corrupción.
- Pasar la carpeta a un USB o disco externo funciona siempre como método manual, aunque no haya sincronización con Drive.
- En un equipo o móvil nuevo, «Traer desde Google Drive» baja la bóveda sincronizada (cifrada) y se desbloquea con la contraseña de siempre. En Android la bóveda vive en la carpeta privada de la app y no se copia en las copias de seguridad de Android (D-101).
- Conectar con Google (traer la bóveda o conectar Drive) es un trabajo del motor: la pantalla muestra cada paso (iniciar sesión, conectar, buscar la bóveda, descargarla con su avance), se puede cancelar y se retoma si la interfaz se recarga. Si el navegador no consigue volver a la app, se pega la dirección a la que Google lo ha llevado (http://127.0.0.1:…). En Android, mientras dura, un servicio en primer plano con su aviso evita que el sistema congele la app y le corte la red al pasar al navegador; la página de Google tiene un botón «Volver a Mellow Reader» (D-118).

---

## 4. Sincronización entre equipos y copias de seguridad

El usuario trabaja en varios ordenadores (Windows y Linux) y algunos pueden estar apagados una semana o más.

Google no ofrece cliente oficial de Google Drive para escritorio en Linux, así que la app sincroniza por su cuenta usando la API de Google Drive. Usará el permiso más restrictivo posible, que solo da acceso a los archivos que crea la propia app (`drive.file`, **verificar**).

### Sincronización

Por cambios desde la 0.19 (D-125):

- **Solo viaja lo que cambia.** Cada equipo apunta las filas que cambia y las sube en paquetes pequeños, comprimidos y cifrados. Los demás equipos bajan solo los paquetes que aún no tienen. La base de datos entera (instantánea) solo se sube cuando compensa (D-133): si los paquetes ya pesan la mitad que la última instantánea (y al menos 32 MB) o pasan de 2.000; nunca por antigüedad, nunca desde el móvil y nunca con datos móviles. Se sube compacta (`VACUUM INTO`, cifrada con la misma clave, sin el hueco de lo borrado) y `sync.json` apunta su tamaño.
- **Sin conflictos.** Si dos equipos cambian cosas a la vez, se juntan. Si cambian la misma fila, gana el cambio más reciente: reloj híbrido, con el id del equipo para desempatar. Un equipo que lleva tiempo sin sincronizar se pone al día desde la última instantánea sin perder lo que tenía sin subir.
- **Sola y sin que se note:**
  - al poco de cada cambio, con como mucho una subida automática cada 2 minutos: los cambios seguidos (pasar páginas leyendo) van juntos en un paquete (D-131);
  - al abrir y al volver a la app (ventana a la vista, móvil en primer plano);
  - cada minuto mientras está abierta;
  - al cerrar, bloquear o pasar el móvil a segundo plano.
  - Las automáticas no enseñan nada, salvo que muevan algo grande (más de 256 KB o más de 5 paquetes), ni dan error si no hay red.
- **Botón manual** «Sincronizar ahora» en la barra de estado y en Ajustes.
- **Archivos y libros:** solo los que faltan (por su HMAC). Los libros, en todos los equipos.
- **Ligera (D-131):**
  - Lo que no cambia no viaja: los disparadores ignoran `fetched_at`, `synced_at` y `updated_at` si no cambia nada más.
  - El móvil baja hasta 6 paquetes a la vez y recuerda los ids de Drive entre sincronizaciones: mirar si hay algo nuevo son 2 peticiones.
  - **Con datos móviles** (red de pago por uso, la decide Android) solo viajan los cambios y las miniaturas; libros y archivos se bajan con wifi o al abrirlos. Ajuste del móvil «Con datos móviles, bajar también libros y archivos» (`sync.mobileFiles`, no viaja).
- **Tras una versión que cambia la base de datos (D-136):** el ordenador sustituye la instantánea de la nube por una con el formato nuevo, y lo que mande un equipo sin actualizar de lo que ya no existe no entra. Los archivos que ya no usa nada se quitan también de la nube, unos cuantos en cada sincronización.
- **Época nueva:** al pasar del formato anterior, al rotar la clave maestra y al restaurar una copia. Los demás equipos se ponen al día desde su instantánea.
- **Nunca se descarta nada (D-126):** un equipo que se encuentra una época que no es la suya guarda antes, cifrado, todo lo suyo y luego lo junta con la nueva. Entra lo que falta y, si está en los dos, gana lo editado más tarde. Lo único que manda sin juntarse es una copia restaurada a propósito.
- **Contraseña:** el cambio de contraseña viaja en un paquete.
- **Sin avisos para elegir versión (D-126):** tampoco al llegar del formato anterior con cambios sin subir; se juntan.
- Todo se cifra antes de subirse. Google nunca ve datos en claro.

### Copias de seguridad

- Cada 3 días (configurable), una instantánea versionada en una carpeta de copias de Drive y otra en `backups/`.
- Retención por defecto: las 10 últimas más una por mes. Configurable.
- Restaurar una copia desde Ajustes, con vista previa de fecha y tamaño.

### Implementación (fase 5)

- **Destinos:** Google Drive (permiso `drive.file`, verificado como no sensible) o una carpeta del equipo (USB, disco de red o carpeta que ya sincroniza otro programa). Se configura en Ajustes → Sincronización y copias.
- **Al abrir:** como el token de Google vive dentro de la base de datos cifrada, la comprobación se hace justo después de desbloquear (no antes).
- **Formato 2 (D-125):**
  - `sync.json` (época, instantánea actual y la anterior);
  - `snapshots/<id>/crm.db` y `vault.json`;
  - `changes/<época>/<equipo>-<n>.bin` (paquetes);
  - `files/` y `thumbs/`.
  - El formato 1 (la base de datos entera en cada sincronización) solo se lee para pasar al 2.
- **Mismo comportamiento en el móvil (D-127):** el móvil lleva un SQLite más antiguo (3.49) que el escritorio. El CI pasa los tests unitarios también con él, y la autoprueba de cada instalación sincroniza una bóveda de prueba.
- Al suspender el equipo no hay tiempo de subir: se sube la próxima vez (normalmente ya se subió a los pocos segundos del cambio).
- **Copias:** cada 3 días por defecto, en el propio equipo. A la nube solo si se activa «Subir también las copias a la nube» (y nunca con datos móviles), porque cada copia es la base de datos entera y la nube ya guarda la bóveda (D-133). Retención por defecto: las 10 últimas más la última de cada mes, solo para las automáticas. Las «antes de sincronizar» se quedan en las 3 últimas (D-125); las demás (antes de actualizar, de restaurar…) no se borran solas.
- **Restaurar:** desde Ajustes, con fecha, motivo, tamaño y dónde está la copia. Si es de una contraseña anterior, la bóveda queda bloqueada para entrar con aquella contraseña. Lo restaurado empieza una época nueva en la próxima sincronización y los demás equipos lo reciben.
- **Redes que fallan (D-124):** cada llamada a Drive tiene límite de tiempo y se repite ante fallos de red, 429 y 5xx. Una subida grande sigue desde lo que Drive ya ha recibido y una descarga cortada sigue con Range. Un archivo que no baja no impide bajar los demás; al final se avisa. Nunca se queda en «sincronizando» sin terminar.
- **Progreso:** qué hace (comprobar, subir o bajar; si es la base de datos entera o un archivo, D-133), cuántos archivos y cuántos MB, en Ajustes, en la barra de estado y, en el móvil, como una línea bajo la barra superior.
- **Mientras sincroniza:** en Android, servicio en primer plano y pantalla encendida (no se bloquea por inactividad); en el escritorio, el equipo no se suspende.

### Riesgos a verificar

- Las apps de Google en modo "pruebas" pueden tener tokens de actualización que caducan a los pocos días, lo que obligaría a reconectar Drive cada semana. **Verificado (fase 5):** en modo de pruebas con usuarios externos el token caduca a los 7 días; publicando la app (en producción) y pidiendo solo permisos no sensibles como `drive.file`, Google no exige verificación y el token no caduca así. Ajustes explica cómo hacerlo paso a paso.

---

## 5. Seguridad

- **Contraseña maestra** al abrir la app. Todo se cifra con una clave maestra aleatoria; en `vault.json` se guarda esa clave cifrada dos veces (dos "ranuras"): con una clave derivada de la contraseña con Argon2id y con otra derivada de la clave de recuperación. La clave maestra nunca se guarda en claro en disco y solo está en memoria mientras la bóveda está desbloqueada.
- **Clave de recuperación**: se genera una vez al crear la bóveda y se muestra para imprimir o guardar. Sirve para poner una contraseña nueva si se olvida la actual. Sin contraseña ni clave de recuperación los datos son irrecuperables, y la interfaz debe decirlo claramente en ese momento.
- **Bloqueo automático** tras un tiempo de inactividad configurable (15 minutos por defecto), y también al suspender el equipo o bloquear la sesión del sistema.
- **Cambiar contraseña** vuelve a cifrar solo la ranura de la contraseña: es instantáneo y no hace falta re-cifrar la base de datos ni los archivos.
- **Rotar la clave** (opcional, desde Ajustes): genera una clave maestra nueva, re-cifra la base de datos y las claves de archivos, y genera una clave de recuperación nueva. Antes hace una copia de seguridad, y está diseñado para completarse aunque se corte a medias.
- Los tokens (Google) se guardan solo dentro de la base de datos cifrada.
- Endurecimiento de Electron según CLAUDE.md.

---

## 6. Motor de datos personalizable (núcleo)

Es la pieza más importante: todo lo demás se construye encima. Inspirado en Notion y Airtable.

### Entidades

Entidades de sistema: nota, tarea, contacto y libro. Además, colecciones personalizadas: el usuario crea sus propias tablas con los campos que quiera.

*Fase 12:*
- Las colecciones se crean en Ajustes → Colecciones con nombre en plural y en singular, género y letra. Aparecen en la barra lateral, en el grupo «colecciones».
- Nacen con los campos «Nombre» y «Notas» y la vista «Todos». Después admiten cualquier campo, vista, relación (también con las entidades de sistema), fórmula, búsqueda, papelera e historial.
- Solo se borran vacías y cuando ninguna otra entidad las enlaza (D-084).

### Campos personalizados

*Arreglos tras la 0.13:* los campos de cada sección se editan desde la propia sección (botón «⚙ Ajustes»), no desde Ajustes generales (D-088).

- Tabla de definiciones: entidad, clave, etiqueta, tipo, configuración, orden, visible, obligatorio.
- Tipos: texto, texto largo con formato, número, moneda, porcentaje, fecha, fecha y hora, casilla, selección, selección múltiple (opciones con color, editables), URL, email, teléfono, archivos, relación con otra entidad, valoración, lista de comprobación, repetición, fórmula y resumen (agregado sobre una relación).
- Filtros de fecha relativos a hoy: es hoy, antes de hoy, próximos 7 días, últimos 7 días y este mes.
- Los valores se guardan en una columna JSON por registro, con el id del campo como clave (así renombrar un campo no toca los datos). Cuando una vista filtra por un campo numérico, de fecha, de selección o casilla, se le crea un índice sobre la expresión JSON.
- Fórmulas: usan la clave del campo (p. ej. `SI(gasto > 0; valor / gasto; 0)`), argumentos separados por «;» como en Excel en español y decimales con punto. Se detectan los errores de sintaxis, los campos inexistentes y las referencias circulares al guardar.
- Eliminar un campo es reversible: los valores se conservan y el campo se puede restaurar.
- Los campos de sistema también se pueden renombrar, ocultar y reordenar.

### Relaciones

Tabla genérica de vínculos (campo de relación, id de origen, id de destino, posición). Cada campo de tipo relación indica a qué entidad apunta y si admite uno o varios registros. Así una tarea puede estar vinculada a una nota, a varias cosas a la vez o a nada.

### Vistas

- Cada entidad admite varias vistas guardadas: tabla, lista, kanban, calendario y galería.
- Cada vista guarda filtros, orden, agrupación, columnas visibles, anchos y densidad.
- Cambiar entre vistas es un clic.

### Edición fácil

- Edición en línea en tablas y panel lateral de detalle para cada registro.
- Crear desde cualquier vista (fila nueva, tarjeta nueva en una columna del kanban, clic en un día del calendario).
- Duplicar registros.
- Borrar envía a una papelera; restaurable durante 30 días (configurable).
- Deshacer y rehacer (Ctrl+Z, Ctrl+Mayús+Z) para las acciones recientes.
- Paleta de comandos (Ctrl+K) y búsqueda global.
- Historial de cambios por registro.
- Exportar cualquier vista a CSV (separador «;», coma decimal y BOM, para abrirlo con Excel en español; protegido contra la inyección de fórmulas).
- Ctrl+Z deshace las acciones de la sesión (hasta 100). Mientras se escribe en un campo de texto, Ctrl+Z deshace el texto, como en cualquier programa.

---

## 7. Módulos

### 7.1 Desbloqueo e Inicio

- Pantalla de contraseña con una animación ASCII a la derecha (gravedad como en yellowmellow.cc, el ojo o la cerradura; elegible en Ajustes, D-096). Por defecto, una distinta cada vez; en el móvil va encima del formulario y se oculta con el teclado abierto (D-119).
- **Perfil:** un bloque de Ajustes con nombre, foto, moneda y zona horaria. La foto se reduce a 256 px y va dentro de la base de datos cifrada; la zona horaria decide qué es «hoy».
- **Inicio:** cinco tarjetas, que se ordenan o se quitan con «Personalizar»: Lectura (el libro que estás leyendo, racha y objetivo), Lo importante de hoy (noticias), Tareas de hoy y atrasadas, Este mes (finanzas) y Notas recientes y fijadas.
- **Tu semana (D-149):** el domingo y el lunes, una tarjeta con lo leído, el dinero, las tareas, las noticias en rojo y lo que viene. Aviso el domingo por la tarde, que se puede apagar.
- **Barra lateral:** Inicio y Biblioteca; Tareas, Notas, Contactos, Finanzas, Noticias y Mercados; y las colecciones del usuario. En el móvil, la barra inferior trae Inicio, Biblioteca, Tareas y Notas.

### 7.2 Biblioteca y lector (fase 15)

Para leer libros dentro de la app, sobre todo en el móvil (D-123). Es para leer, no para estudiar: sin subrayados, notas ni repaso.

- **Libros:** PDF, EPUB, MOBI, AZW3, FB2 y CBZ, sin DRM. Se añaden desde el selector del sistema y se guardan cifrados en la bóveda como cualquier archivo. Del propio archivo salen el título, el autor y la portada, que queda como miniatura cifrada. Son registros de la colección «Biblioteca» (motor de datos): estado (por leer, leyendo, leído, abandonado), valoración, etiquetas, fechas de inicio y fin, páginas y notas, con sus vistas (estantería, tabla y kanban por estado). La estantería se busca por título, autor o serie, se ordena y se filtra por etiqueta; la serie y su número salen del propio archivo, si los trae (D-137).
- **Sincronización:** se sincronizan como el resto de la bóveda. En el móvil se bajan siempre, aunque pasen del límite de descarga automática de archivos.
- **Lector:** a pantalla completa.
  - En el móvil: toques a los lados o deslizar para pasar página, centro para ver u ocultar los controles, botones de volumen (opcional), pantalla siempre encendida y sin barras del sistema mientras se lee.
  - En el ordenador: flechas; una página a la vez y, si se elige, dos cuando caben.
  - **Lector a fondo (D-137):**
    - al abrir la app, directo al libro que se está leyendo (si se ha abierto en los últimos 14 días; se apaga en Apariencia);
    - buscar en el libro, sin tildes ni mayúsculas, con los resultados por capítulo o página y marcados en el texto;
    - las notas al pie se leen en una ventanita sin perder la página;
    - tras saltar (índice, enlace, búsqueda o barra), un botón para volver;
    - leer en voz alta con las voces del sistema, párrafo a párrafo, con pausa y velocidad;
    - en el ordenador las barras no tapan el texto.
  - Índice, barra de avance, página, porcentaje y tiempo que queda del capítulo y del libro con tu ritmo. En los ebooks, la página es de pantalla, calculada con la letra de ahora (D-132); las posiciones de 1.500 caracteres solo salen si aún no se puede calcular.
- **Apariencia:** temas (como la app, papel, sepia, noche, negro), letra, tamaño, interlineado, márgenes, justificado, página a página o continuo, dos páginas si caben y atenuar. Se guarda por tipo de equipo (móvil u ordenador).
  - **Formato (D-135):** por defecto, el clásico, como un libro impreso: papel blanco, letra clásica (Tinos, del estilo de Times), texto justificado con guiones, una sola página y líneas de unas 75-80 letras. «Formato → El de antes» vuelve al de hasta la 0.20.4: los colores de la app, la letra del libro y dos páginas si caben.
  - **Más a tu gusto (D-137):** temas crema, gris, azul noche y uno con tus colores; ancho de la página, márgenes de arriba y abajo, párrafos con sangría o con hueco, guiones, animación, qué se ve con los controles ocultos (página, porcentaje, lo que queda o nada) y qué hace cada toque. «El mío» guarda la apariencia entera para volver a ella de un toque.
  - **Letra (D-124):** la del libro, con o sin remates del sistema, o una de las que van con la app (Tinos, EB Garamond, Literata, Atkinson Hyperlegible y OpenDyslexic, licencia OFL). Tamaño del 60 al 400 %, también con los botones A− y A+ de la barra de arriba, y vale para todos los libros, aunque fijen la letra en píxeles: el texto normal del libro pasa a ser el tamaño elegido y lo demás va en proporción (D-132). Grosor (normal, más gruesa, negrita) y espacio entre letras y palabras.
  - **PDF:** ajuste a la pantalla, pellizco para ampliar, inversión de colores en temas oscuros y, para escaneados antiguos, realzar el texto (gris y más contraste) y recortar márgenes.
- **Seguimiento:**
  - por dónde va cada libro, sincronizado entre equipos;
  - ratos de lectura (solo el tiempo leyendo: los huecos de más de tres minutos sin pasar página no cuentan);
  - racha de días, tiempo de hoy, últimos 7 días y objetivo de libros al año;
  - tarjeta «Lectura» en Inicio;
  - al llegar al final, «¿Lo has terminado?» marca el libro como leído.
- **Buscar en todos los libros (D-147):** «Buscar dentro» encuentra una palabra o frase en toda la biblioteca y abre el libro en ese sitio, sin mover la página por la que se iba. El texto se saca una vez por equipo.
- **Diccionario (D-152):** un modo del lector en el que tocar una palabra (o arrastrar sobre una expresión corta) enseña su definición. Inglés sin conexión; lo que no esté, y el español, en internet, con la traducción al español de las palabras inglesas. Se puede apagar la parte de internet.
- **Horas de cada libro (D-150):** en su portada y en Curiosidades, donde se elige qué libros cuentan para la media de palabras por minuto y de páginas por hora (D-151).
- **Curiosidades (D-148):** hora y día de leer, ritmo y lo que queda de cada libro, en un enlace pequeño al final de la Biblioteca.
- **Seguridad:** el ebook se pinta en un marco con otro origen y su propia CSP, sin acceso a la app ni a la red (D-123). Los PDF, con pdf.js, que no ejecuta su JavaScript. En Android la WebView deja cargar esos marcos internos (el del lector y los `blob:` de cada capítulo); cualquier otra navegación se abre fuera o no se carga (D-128).

### 7.3 Tareas

- Estados por defecto: Pendiente, En curso, En revisión, Hecha. Editables (nombre, color, orden).
- Campos: título, descripción con formato, fecha límite, prioridad, etiquetas, checklist o subtareas, adjuntos, estimación de tiempo, vínculos (ninguno, uno o varios).
- Vistas intercambiables: kanban, lista, tabla y calendario.
- Recurrentes: diaria, semanal en días concretos, mensual o regla personalizada. La siguiente se genera al completar la actual o según calendario (elegible por tarea).
- Avisos: secciones "Hoy" y "Atrasadas" e indicadores en la barra lateral, y un aviso del sistema al día que solo dice cuántas hay (D-107).
- *Fase 3:* el estado es un pipeline (opciones con color y la marca «Fin» para las que cuentan como terminadas). Checklist y repetición son tipos de campo propios del motor. Los adjuntos llegan con los archivos (fase 4). Vistas iniciales: Tablero, Hoy, Atrasadas, Todas y Calendario. La barra lateral muestra cuántas tareas hay para hoy o atrasadas (en rojo si hay atrasadas) y el inicio las lista.

### 7.4 Notas y contactos

- **Notas:** título, contenido con formato, tipo, etiquetas, fecha, fijada y tareas enlazadas.
- **Contactos:** nombre, empresa, cargo, email, teléfono, LinkedIn y notas. «Empresa» es texto; en las bóvedas anteriores, la migración puso ahí el nombre del cliente enlazado (D-136).

### 7.5 Finanzas (fase 18)

Para saber cada mes cuánto ha entrado, cuánto ha salido y cuánto se ha apartado. Los datos reales van solo en la bóveda; aquí no se escriben cifras personales.

- **Mes:** ingresado, gastado, apartado y lo que queda; en qué se va el dinero, y la lista de movimientos. Basta con el total de ingresos y una cifra de gastos; el detalle es opcional.
- **Movimientos:** ingreso, gasto, apartar (al ahorro) o sacar del ahorro, con fecha, concepto, categoría y de quién es (personal o LLC). Se ve todo junto o por separado.
- **Lo que se repite cada mes** se guarda una vez y se añade a cada mes de un toque. Nada se añade solo.
- **Aviso mensual** para apuntar lo ingresado y lo gastado el mes que acaba: en la propia sección, en la barra lateral, en Inicio y como aviso del sistema una vez al día, sin importes, hasta marcar el mes como repasado. Se elige el día o se apaga.
- **Historial:** gráfica de los últimos 12 meses y tabla de todos.
- **Ahorro:** porcentaje de lo ingresado que se quiere apartar (20 % de serie), para qué se ahorra, cuánto hace falta y cuántos meses quedan a este ritmo.
- **Extracto del banco (D-145):** se elige el CSV y la app adivina las columnas, el formato de los números y el de las fechas (se pueden corregir). Propone la categoría, avisa de lo que ya está y el usuario marca qué añadir. Importar dos veces el mismo extracto no duplica nada. El archivo se lee en el equipo y no se guarda.
- **Suscripciones (D-145):** importe, cada cuánto y un día de cobro; coste al año, próximo cobro y aviso unos días antes, sin nombres. Los cobros que han llegado se añaden al mes de un toque, como los fijos.
- **Inflación (D-146):** cuánto poder de compra ha perdido lo ahorrado y cómo quedará dentro de un año, con el índice oficial de España o de la zona euro.
- **Otras monedas:** se convierten a la del perfil con el tipo del BCE de ese día. Sin tipo, el importe se ve, pero no se suma.
- Importes en céntimos enteros, nunca en coma flotante. Los totales se calculan a partir de los movimientos.
- Exportar a CSV. El colchón, el simulador y la inversión quedan para la fase 19, cuando el usuario empiece a invertir.

### 7.6 Noticias (fase 18)

Titulares de la más nueva a la más antigua, en tres pestañas:

- **Economía:** bolsa, oro y plata, bancos centrales, inflación, deuda y materias primas. Se filtra por tema.
- **Política:** lo que puede mover la economía (elecciones, investiduras, presupuestos, impuestos, decretos, vivienda, pensiones, regulación, aranceles, sanciones), en Cataluña, España, Europa y el mundo. Lo demás de la actualidad política no sale (D-142).
- **Escuela austriaca:** artículos de institutos liberales y austriacos, vídeos del Instituto Mises, charlas (se señala si son en Barcelona) y libros nuevos de sus autores, con enlaces a las agendas de Barcelona que hay que mirar a mano.

Reglas comunes:

- **Marcas según la escuela austriaca** en Economía y Política: peligro (rojo: bajan los tipos, se crea dinero, controles de precios, expropiaciones, rescates), atención (ámbar: suben los tipos, inflación, deuda, impuestos, aranceles, decretos, subvenciones, regulación, salario mínimo, recesión), buena señal (verde) e informativa. Se explica el motivo en una frase.
- **Reglas a la vista, no una IA:** se mira el titular. En las decisiones de la Fed y el BCE se abre la nota oficial. Lo que solo se comenta («podría bajar») no llega a rojo.
- **Fuentes:** canales públicos sin clave (RSS, Atom y Open Library para los libros). Cada una se puede apagar. No se envía nada del usuario.
- Se guardan el titular y el enlace, nunca el artículo, que se abre en el navegador. Se borran a los 30 días (se elige de 7 a 180) y no se sincronizan.
- **A tu manera (D-143):**
  - **Guardadas:** con la estrella y una nota; no caducan y sí se sincronizan.
  - **Cambiar una marca:** la de una noticia o la de todas las que digan unas palabras. Cuenta también para los avisos.
  - **Temas que sigo:** unas palabras y sale toda su historia (hasta un año), de cualquier medio, aunque no encaje en ninguna pestaña.
  - **La misma historia en varios medios** sale una vez y se despliega para comparar titulares.
  - **Autores:** una ficha con lo que tienes en la biblioteca, sus libros (Open Library) y dónde se le nombra. Se pueden añadir autores.
  - **Charlas:** se apuntan en Tareas con su fecha, con un aviso el día antes.
  - **Inicio:** tarjeta con lo importante de las últimas 24 horas, primero lo rojo.
- **Aviso del sistema** cuando sale algo en rojo (D-141): con la app abierta y la bóveda desbloqueada se mira cada 10 minutos. Un hecho contado por varios medios avisa una vez. Se apaga en Ajustes → Avisos.
- Informa; no recomienda comprar ni vender, ni a quién votar.

### 7.7 Mercados (fase 18)

- **Precios (D-146):** oro, plata y tus criptomonedas favoritas (hasta 15, elegidas entre todas las que cotizan en euros en Kraken), en euros o dólares según el perfil, con la variación del día y su gráfica.
- **Temperatura de la economía:** tipos del BCE y de la Fed, inflación de España, la zona euro y EE. UU., crecimiento del dinero (M3), euríbor y euro/dólar, con su historia y una marca según la escuela austriaca.
- Fuentes oficiales y sin clave: BCE, Eurostat, Fed de Nueva York y BLS; precios de Kraken y gold-api.com. Se miran al entrar y cada 5 minutos con la pantalla abierta; los datos oficiales, cada 12 horas. No se sincronizan.
- Informa; no recomienda comprar ni vender.

### 7.8 Ajustes

Perfil (nombre, foto, moneda y zona horaria) · bóveda · seguridad (contraseña, autobloqueo, clave de recuperación; en el móvil, cuánto sigue desbloqueada tras salir de la app, D-130) · barra inferior del móvil (qué secciones y en qué orden, D-129) · sincronización y copias · apariencia (selector de temas con los predefinidos claro y oscuro, temas propios creados y editados desde la app, densidad compacta o cómoda) · campos, etiquetas, estados y pipelines · versiones nuevas: aviso al abrir la bóveda y cada hora, «Buscar ahora» y «Actualizar» desde la app con la huella SHA-256 comprobada (Windows, AppImage, .pacman con su comando y Android; D-114, D-120).

---

## 8. Diseño visual

- **Idiomas (arreglos tras la 0.13, D-090):** español de España (por defecto) e inglés británico. El idioma se elige en la pantalla de contraseña (ES/EN) y en Ajustes → Apariencia; la ventana se recarga en el nuevo idioma. En inglés los números son 1,234.56, las fechas siguen dd/mm/aaaa y la semana empieza en lunes. Los textos que crea la app de serie (campos, vistas, etapas, plantillas) se ven traducidos; los que escribe el usuario no se tocan.

- Debe parecerse al portfolio del usuario: https://yellowmellow.cc
- **Primera tarea de diseño (fase 0):** abrir la web, extraer colores, tipografías, radios, espaciados, tono de los textos y elementos característicos, y documentarlos como tokens en `docs/DESIGN.md`. Si la web no se puede leer, pedir capturas al usuario. No construir pantallas antes de que el usuario apruebe esos tokens.
- Adaptación a una app con mucha densidad de datos: cifras con números tabulares, dos densidades (compacta por defecto y cómoda), tema oscuro por defecto y tema claro, contraste accesible.
- **Temas:** el diseño se define con tokens. Cada tema da un valor a cada token y la app tiene un selector de temas. En la fase 12 el usuario crea temas propios y los edita desde la propia app (Ajustes → Apariencia): parte de un tema, cambia cada token con vista previa en directo y la app avisa de las parejas de texto y fondo que no llegan a contraste AA (D-081). Los temas se exportan e importan como archivo JSON, se pueden pedir a cualquier IA y admiten esquinas redondeadas, fondo de imagen o vídeo (D-089) y color propio para los iconos (D-094). Si el color de marca es claro (p. ej. un amarillo), usarlo como fondo de acento o en superficies con texto oscuro, nunca como color de texto sobre blanco.
- Evitar el aspecto genérico de SaaS (todo en tarjetas iguales con sombra gris y degradados). La identidad del portfolio manda.
- Textos de interfaz en español, en minúscula inicial, con verbos claros en los botones ("Guardar cambios", no "Enviar"). Los estados vacíos indican qué hacer a continuación.

---
- **Iconos (D-094):** la barra lateral usa iconos SVG (Lucide). Cada sección trae uno de serie y se puede cambiar en Ajustes → Iconos de las secciones. Su color va en el tema (`icon`, `iconActive`).
- **Ancho y barras de desplazamiento (D-093):** las páginas ocupan todo el ancho de la ventana y las barras de desplazamiento llevan los colores del tema.
- **Tema de serie «Mellow» (D-097):** al estilo de los escritorios de Hyprland, con paneles flotantes separados por huecos, esquinas redondeadas, borde en degradado ámbar→naranja en el panel activo, barras en píldoras, títulos sin mayúsculas y animaciones suaves. Sin transparencia de serie. Cada tema define su estilo (disposición clásica o flotante, huecos, borde, transparencia «cristal» o de ventana, opacidad, desenfoque, animaciones y títulos) y todo se cambia en el editor de temas. Los temas anteriores siguen como «Clásico oscuro» y «Clásico claro».

## 9. Fases de construcción

Cada fase termina con algo que funciona, tests y build verificado en Windows y Linux.

| Fase | Contenido |
|---|---|
| 0. Cimientos | Repositorio, Electron + React + TypeScript, empaquetado Windows y Linux funcionando, IPC tipado, bóveda, contraseña y cifrado, migraciones, tokens de diseño aprobados, estructura de la interfaz (barra lateral, barra de estado, Ctrl+K). |
| 1. Motor de datos | Entidades, campos personalizados, relaciones, vistas (tabla, lista, kanban, calendario, galería), filtros y orden, papelera, deshacer, búsqueda global, historial de cambios, exportar CSV. |
| 2. Clientes e inicio | Perfil, clientes, contactos, pipelines editables, pantalla de inicio básica. |
| 3. Tareas y briefs | Tareas con estados, vistas, recurrencias y vínculos; briefs libres y sistema de plantillas. |
| 4. Archivos y creatividades | Almacenamiento por hash cifrado, miniaturas, biblioteca de creatividades y copies, etiquetas, versiones, swipe file. |
| 5. Google Drive | Sincronización entre equipos, resolución de conflictos, copias cada 3 días, restauración. |
| 6. Meta I | Conexión, cuentas asignadas a clientes, estructura, métricas diarias, importación histórica, sincronización horaria con ventana de atribución, divisas y zonas horarias. |
| 7. Meta II | Tabla tipo Ads Manager, presets de columnas, métricas calculadas, desgloses, vínculo creatividad-anuncio, rendimiento por etiqueta. |
| 8. Análisis | Dashboards, comparativas, alertas. |
| 9. Negocio | Facturación y cobros, informes PDF, herramientas de compresión de archivos. |
| 10. Gmail | Hilos por cliente y contacto. |
| 11. X y LinkedIn | Conectores por API si son gratuitos; si no, importación de CSV con mapeo guardado. Retirado en la 0.13.3 (D-091). |
| 12. Personalización avanzada | Colecciones personalizadas, plantillas de brief definitivas, widgets de inicio configurables, editor de temas (crear y modificar temas desde la app). |
| 13. Móvil | App de Android con el mismo motor e interfaz adaptada a pantalla táctil; la bóveda se trae y sincroniza con Google Drive (D-101). Todo cabe a lo ancho, también en un móvil de 360 px: menús y diálogos como hojas que suben desde abajo, tablas sin columnas fijas, estadísticas de dos en dos (D-122), la cabecera de la ficha en dos filas y el visor de archivos a pantalla completa (D-134). Barra inferior a tu gusto (D-129). Al salir de la app sigue desbloqueada el tiempo elegido, 15 minutos por defecto (D-130). |
| 14. Rendimiento y negocio | Objetivos por cliente con colores de verde a rojo en Campañas, lista de arranque, ritmo de gasto del mes, fatiga creativa, avisos del sistema, registro de tests A/B, beneficio por hora y resumen semanal (D-104 a D-109). |
| 15. Biblioteca y lector | Libros en PDF y ebook cifrados en la bóveda, lector pensado para el móvil con apariencia a tu gusto, posición sincronizada, ratos de lectura, racha y objetivo anual (D-123). |
| 16. Limpieza | Fuera todo lo de media buying, clientes, facturación, informes, Gmail y herramientas (fases 2 a 4, 6 a 11 y 14), con copia de seguridad antes. Se quedan biblioteca, tareas, notas, contactos y colecciones (D-136). |
| 17. Lector a fondo | Abrir en el libro que se está leyendo, buscar en el libro, notas al pie sin perder la página, volver tras un salto, lectura en voz alta, colecciones y series, y más personalización. |
| 18. Finanzas | Movimientos, resumen e historial de cada mes, aviso mensual y objetivo de ahorro (D-138). Noticias de bolsa, oro y bancos centrales marcadas según la escuela austriaca (D-139). Extractos del banco, suscripciones y mercados (D-145, D-146). |
| 19. Inversión | Colchón, simulador, cartera e impuestos. Cuando el usuario empiece a invertir. |

Hasta la fase 5, el traslado entre ordenadores se hace copiando la carpeta de la bóveda manualmente.

---

## 10. Cuestiones abiertas

- **Fase 19:** meses de colchón, reparto e impuestos (la app se usa con una LLC). Hay que comprobarlo en fuentes oficiales antes de programarlo.
