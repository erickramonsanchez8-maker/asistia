# ASISTIA Móvil · Publicación y uso

URL de publicación: https://erickramonsanchez8-maker.github.io/asistia/app/

## Qué incluye

- Aplicación web adaptable para iPhone y Android, con el logotipo oficial ASISTIA integrado en el encabezado y la pantalla de acceso.
- Alta de un administrador principal y empleados con número de empleado y PIN personal de seis dígitos.
- Validación de PIN mediante PBKDF2 con SHA-256 y salt individual.
- Registro de entrada, inicio de comida, fin de comida y salida.
- Los movimientos se agregan como eventos nuevos; la interfaz no permite editar ni eliminar asistencias.
- Aclaraciones separadas y revisables por administración.
- Reporte de asistencia en PDF rasterizado (páginas como imagen, sin celdas ni texto seleccionable); no exporta Excel ni CSV.
- Registro facial por empleado con cuatro muestras, PIN personal y consentimiento expreso.
- Acceso opcional mediante comparación facial 1:1 contra la plantilla del empleado en el almacenamiento local.
- Respaldo exportable cifrado con AES-GCM y contraseña independiente.
- Cierre automático de sesión por inactividad y al dejar la aplicación en segundo plano.
- Sin GPS y sin sincronización externa de datos.

## Primer uso

1. Abre la URL desde Safari o Chrome usando HTTPS.
2. Crea el espacio de trabajo y el PIN del administrador.
3. En **Personal**, registra el número, nombre y PIN de cada empleado.
4. Cada empleado entra con su número y PIN. Puede registrar movimientos desde **Mi jornada**.
5. Las aclaraciones se consultan desde su propio historial y el panel de administración.
6. En **Ajustes**, descarga periódicamente un respaldo cifrado y conserva la contraseña en un lugar distinto.

## Reporte PDF

Desde **Registros**, selecciona **Descargar reporte PDF**. El documento incluye resumen, periodo, folio, número y nombre del empleado, movimiento y fecha/hora. Se genera como páginas rasterizadas para que el contenido no sea seleccionable ni se comporte como una hoja de cálculo editable. El PDF sigue siendo un archivo que podría anotarse o manipularse con herramientas externas; no es un mecanismo de firma digital.

## Reconocimiento facial y privacidad

- En **Personal**, el administrador selecciona **Registrar rostro**. El trabajador introduce personalmente su PIN, acepta el aviso y completa cuatro capturas con pequeñas variaciones de orientación.
- El acceso facial solicita el número de empleado y compara una muestra nueva únicamente contra la plantilla de ese trabajador (comparación 1:1).
- La cámara y los modelos procesan imágenes dentro del navegador del teléfono. ASISTIA no guarda fotografías ni vídeo; sí conserva una plantilla matemática facial de 128 valores por muestra, que es dato biométrico sensible y permanece en IndexedDB de ese dispositivo.
- La librería JavaScript y los pesos del modelo se cargan desde jsDelivr. Las capturas de cámara se procesan dentro del navegador; el flujo de ASISTIA no envía fotos ni vídeo al CDN. La primera carga requiere conexión. Como la librería se ejecuta en la página, se depende de la integridad del proveedor externo; no se debe usar esta versión para entornos de seguridad crítica.
- El trabajador puede retirar su plantilla desde **Seguridad** con su PIN. El administrador puede retirarla desde **Personal** con el PIN administrativo. Cambiar o restablecer el PIN también elimina la plantilla.
- Esta versión no implementa detección certificada de vida. Una fotografía o pantalla podría engañar al reconocimiento; no debe usarse como única prueba de identidad laboral. El PIN sigue disponible como alternativa.
- La precisión depende de la cámara, iluminación, encuadre y condiciones reales. Antes de usarla para asistencia, prueba altas y accesos de todos los empleados en el teléfono definitivo.

## Almacenamiento y límites

- Los datos se guardan en IndexedDB del navegador de ese teléfono.
- No existe sincronización entre teléfonos ni con ASISTIA PC.
- No es necesario que la computadora esté encendida.
- Esta versión no exige PWA ni registra un service worker. Se necesita conexión para abrir o actualizar la aplicación; la primera vez que se usa reconocimiento facial también se descargan los modelos desde jsDelivr. No se garantiza funcionamiento offline.
- Borrar los datos del sitio/navegador puede borrar la base local. Realiza respaldos cifrados con frecuencia.
- La hora registrada depende del reloj local del teléfono. No hay validación horaria externa.
- Los respaldos incluyen empleados, hashes de PIN, historial, aclaraciones y auditoría, protegidos por la contraseña que establezcas.
- Restaurar un respaldo reemplaza todos los datos locales actuales.
- La aplicación está pensada para un teléfono operativo por empresa/sucursal. No coordina registros concurrentes entre varios dispositivos.

## Validaciones antes de uso productivo

Probar en el teléfono real: configuración inicial, altas, PIN incorrecto, entrada/salida, pausas, cierre de jornada, aclaraciones, inactividad, permisos de cámara, cierre de cámara al mandar la app al segundo plano, alta de cuatro muestras faciales, coincidencia del empleado correcto, rechazo de un rostro distinto, retirada de la plantilla, exportación/restauración del respaldo y pérdida de almacenamiento. Usa datos ficticios hasta validar esos casos.

## Archivos

- `index.html`: entrada web.
- `style.css`: interfaz adaptable.
- `core.js`: IndexedDB, PIN, eventos inmutables, plantillas y comparación facial, y respaldo cifrado.
- `app.js`: vistas y flujos de usuario.

