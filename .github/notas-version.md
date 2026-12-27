Descarga el archivo de tu sistema en **Assets**, aquí abajo. Tus datos no están en el instalador: viven en tu bóveda, así que instalar, actualizar o desinstalar la app nunca los toca.

## Windows

1. Descarga **Mellow-Reader-{{VERSION}}-windows-x64-instalador.exe**.
2. Ábrelo con doble clic. Si aparece «Windows protegió su PC», pulsa **Más información** → **Ejecutar de todas formas**. El aviso sale porque el instalador no está firmado (firmarlo cuesta dinero).
3. Sigue el asistente. Al terminar tendrás **Mellow Reader** en el escritorio y en el menú Inicio.

- **Actualizar:** desde la 0.17.0, con el botón **Actualizar** del aviso de versión nueva (o Ajustes → Actualizaciones): la app baja el instalador, comprueba su huella y lo abre. También puedes descargar la versión nueva e instalarla encima.
- **Desinstalar:** Configuración → Aplicaciones → Mellow Reader → Desinstalar.

## Arch Linux

1. Descarga **Mellow-Reader-{{VERSION}}-linux-x64.pacman**.
2. Abre una terminal y pega esta línea (si tu carpeta de descargas se llama `Downloads`, cambia `Descargas` por `Downloads`):

   ```
   sudo pacman -U ~/Descargas/Mellow-Reader-{{VERSION}}-linux-x64.pacman
   ```

3. Abre **Mellow Reader** desde el menú de aplicaciones.

- **Actualizar:** con el botón **Actualizar** de la app (desde la 0.17.0) se baja y comprueba el archivo, y te da el comando `sudo pacman -U` para instalarlo. O igual que arriba, con el archivo de la versión nueva. Con el AppImage, **Actualizar** lo sustituye y la app se vuelve a abrir.
- **Desinstalar:** `sudo pacman -R crm-mellow`
- **Sin instalar nada:** también está **Mellow-Reader-{{VERSION}}-linux-x86_64.AppImage**. Clic derecho → Propiedades → Permitir ejecutar, y doble clic.

## Comprobar las descargas (opcional)

`SHA256SUMS.txt` tiene la huella SHA-256 de cada archivo. Si coincide con la del archivo descargado, este no se ha alterado.
