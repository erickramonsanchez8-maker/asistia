# Publicación web de ASISTIA

La estructura de GitHub Pages ya está preparada. La aplicación se publicará en:

https://erickramonsanchez8-maker.github.io/asistia/app/

## Completar la carga de la aplicación

Desde el ZIP de publicación, descomprime los archivos y carga en esta carpeta `app/` los archivos originales:

- `app.js`
- `core.js`

Ya están preparados en esta carpeta `index.html`, `style.css`, `manifest.webmanifest`, `sw.js` y `icons/icon.svg`.

El flujo de GitHub Actions descarga la versión fijada de PDF-Lib durante la compilación y genera los iconos PNG a partir del SVG. No subas `pdf-lib.min.js` ni los PNG generados.

Cuando ambos archivos JS estén cargados, crea un archivo vacío llamado `READY` dentro de `app/`. Ese cambio iniciará el despliegue automático.

## Activación inicial de GitHub Pages

En el repositorio, abre Settings → Pages → Build and deployment → Source y selecciona **GitHub Actions**. Después de la primera ejecución correcta, la URL anterior quedará publicada.

No uses datos reales hasta probar el alta, desbloqueo, registro, reportes PDF, respaldo, restauración y modo sin conexión en dispositivos reales.
