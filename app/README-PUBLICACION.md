# ASISTIA Móvil · Publicación y uso

URL de publicación: https://erickramonsanchez8-maker.github.io/asistia/app/

## Qué incluye

- Aplicación web adaptable para iPhone y Android.
- Alta de un administrador principal y empleados con número de empleado y PIN personal de seis dígitos.
- Validación de PIN mediante PBKDF2 con SHA-256 y salt individual.
- Registro de entrada, inicio de comida, fin de comida y salida.
- Los movimientos se agregan como eventos nuevos; la interfaz no permite editar ni eliminar asistencias.
- Aclaraciones separadas y revisables por administración.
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

## Seguridad biométrica: importante en teléfonos compartidos

ASISTIA utiliza WebAuthn y la autenticación local del sistema operativo. La huella o el rostro no salen del teléfono y la aplicación no recibe plantillas biométricas.

Esta verificación confirma a una persona autorizada por el autenticador del teléfono, pero **no compara por sí misma el rostro con la identidad del empleado**. En un teléfono compartido, Face ID/huella normalmente pertenece al propietario o a las personas configuradas en el sistema; no crea una identidad biométrica independiente por trabajador. Por eso, la biometría es opcional y el PIN individual sigue disponible. No se debe presentar como prueba de identidad laboral individual.

Para quitar la credencial biométrica de un empleado, el administrador puede restablecer su PIN; esto elimina también la credencial anterior. El propio empleado puede solicitar al administrador que desactive la credencial con su confirmación.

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

