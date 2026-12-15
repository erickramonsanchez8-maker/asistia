# ASISTIA Móvil · Publicación y uso

URL de publicación: https://erickramonsanchez8-maker.github.io/asistia/app/

## Qué incluye

- Aplicación web adaptable para iPhone y Android.
- Alta de un administrador principal y empleados con número de empleado y PIN personal de seis dígitos.
- Validación de PIN mediante PBKDF2 con SHA-256 y salt individual.
- Registro de entrada, inicio de comida, fin de comida y salida.
- Los movimientos se agregan como eventos nuevos; la interfaz no permite editar ni eliminar asistencias.
- Aclaraciones separadas y revisables por administración.
- Reporte de asistencia en PDF rasterizado (páginas como imagen, sin celdas ni texto seleccionable); no exporta Excel ni CSV.
- Registro de una credencial WebAuthn por empleado desde el directorio de personal, con confirmación del PIN del empleado y del autenticador del dispositivo.
- Acceso biométrico opcional mediante WebAuthn del dispositivo compatible: Face ID, huella o Windows Hello.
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

## Seguridad biométrica: importante en teléfonos compartidos

ASISTIA utiliza WebAuthn y la autenticación local del sistema operativo. La huella o el rostro no salen del teléfono y la aplicación no recibe plantillas biométricas.

Esta verificación confirma a una persona autorizada por el autenticador del teléfono, pero **no compara por sí misma el rostro con la identidad del empleado**. En un teléfono compartido, Face ID/huella normalmente pertenece al propietario o a las personas configuradas en el sistema; no crea una identidad biométrica independiente por trabajador. Por eso, la biometría es opcional y el PIN individual sigue disponible. No se debe presentar como prueba de identidad laboral individual.

Desde el directorio **Personal**, el administrador puede seleccionar **Agregar biometría**. El empleado debe introducir su propio PIN y confirmar con Face ID, huella o Windows Hello en el dispositivo. Para retirarla, el administrador usa **Retirar biometría** y confirma con el PIN administrativo. Restablecer el PIN del empleado también elimina la credencial anterior.

## Almacenamiento y límites

- Los datos se guardan en IndexedDB del navegador de ese teléfono.
- No existe sincronización entre teléfonos ni con ASISTIA PC.
- No es necesario que la computadora esté encendida.
- Esta versión no exige PWA ni registra un service worker. Se necesita conexión para abrir o actualizar la aplicación; no se garantiza funcionamiento offline.
- Borrar los datos del sitio/navegador puede borrar la base local. Realiza respaldos cifrados con frecuencia.
- La hora registrada depende del reloj local del teléfono. No hay validación horaria externa.
- Los respaldos incluyen empleados, hashes de PIN, historial, aclaraciones y auditoría, protegidos por la contraseña que establezcas.
- Restaurar un respaldo reemplaza todos los datos locales actuales.
- La aplicación está pensada para un teléfono operativo por empresa/sucursal. No coordina registros concurrentes entre varios dispositivos.

## Validaciones antes de uso productivo

Probar en el teléfono real: configuración inicial, altas, PIN incorrecto, entrada/salida, pausas, cierre de jornada, aclaraciones, inactividad, biometría compatible, exportación/restauración del respaldo y pérdida de almacenamiento. Usa datos ficticios hasta validar esos casos.

## Archivos

- `index.html`: entrada web.
- `style.css`: interfaz adaptable.
- `core.js`: IndexedDB, PIN, eventos, biometría WebAuthn y respaldo cifrado.
- `app.js`: vistas y flujos de usuario.

