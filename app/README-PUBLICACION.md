# ASISTIA Móvil · Registro electrónico de jornada

Aplicación web móvil alojada en GitHub Pages. La versión con los cambios de cumplimiento 2027 ya está integrada en la rama principal `main`. URL prevista de acceso: https://erickramonsanchez8-maker.github.io/asistia/app/.

## Funciones del módulo de cumplimiento

- **Datos patronales y calendario:** razón social, RFC o registro patronal, centro de trabajo, domicilio, contacto de privacidad y número de personas trabajadoras por centro. La app clasifica microcentro (1–10, exceptuado), pequeño (11–50, 1-ene-2030), mediano (51–250, 1-ene-2029) y grande (251+, 1-may-2027).
- **Expediente laboral:** número y nombre del empleado, CURP, puesto/categoría, fecha de ingreso, jornada ordinaria diaria configurada, centro, contrato y clasificación individual de excepciones de la Disposición Quinta. La excepción de confianza exige confirmar autonomía efectiva y evidencia; un trabajador exceptuado sólo marca si el patrón habilita uso voluntario.
- **Marcaciones:** entrada, inicio y fin de descanso, salida; sello automático del dispositivo, zona horaria y desfase UTC registrados.
- **Consulta individual:** cada trabajador puede consultar su historial y enviar aclaraciones dentro de 15 días desde el registro.
- **Aclaraciones:** la solicitud se conserva; administración deja una resolución separada (aceptada o no procede) con motivo. No se modifica la marcación original.
- **Incidencias:** omisiones de marcación, fallas técnicas, ausencias justificadas, vacaciones, incapacidades, comisiones, descansos y otras.
- **Registro alternativo:** administración puede documentar movimientos hechos fuera de línea u omitidos, conservando hora original y hora de captura posterior. La secuencia integra registros alternativos y electrónicos y permite turnos que cruzan medianoche.
- **Modalidad híbrida:** cada trabajador puede registrar presencial o teletrabajo.
- **Capacitación y checklist:** evidencia de sesiones y lista de actos de implementación a cargo del patrón.
- **Aviso de privacidad:** generador de documento editable, con huella SHA-256 del borrador. Cada trabajador confirma recepción de una versión concreta con su PIN; el acuse queda en la bitácora y en las exportaciones.
- **Cifrado local:** expedientes, marcaciones, aclaraciones y bitácora principal se guardan cifrados AES-GCM en IndexedDB mediante una clave no exportable del dispositivo. Se conservan en claro sólo metadatos mínimos para índices y secuencia diaria (UUID interno, día, tipo y hora). La plantilla facial y la bóveda de cumplimiento también se cifran. Los respaldos cifran el paquete completo con contraseña.
- **Bitácora de integridad:** encadenamiento SHA-256 y firmas ECDSA P-256 locales para eventos, con verificación desde el panel. Los eventos de legado se identifican como migrados; no se presentan como firmados retroactivamente.
- **Reportes:** PDF rasterizado no editable, JSON y CSV. Incluyen datos patronales, clasificación de aplicabilidad, expediente, eventos, incidencias, acuses, aclaraciones, bitácora, resumen de horas ordinarias/extraordinarias estimadas y estado de conservación.
- **Respaldo integral:** respaldo de la base principal y bóveda de cumplimiento protegido con PBKDF2-SHA-256 + AES-GCM; el archivo y la contraseña deben custodiarse por separado.
- **PWA / operación offline:** manifiesto y service worker para cachear el shell; el motor facial se cachea oportunistamente y los modelos se cachean al usarse por primera vez. Requiere conexión inicial para descargar la aplicación, el motor y los modelos.

## Secuencia de puesta en marcha

1. Abre ASISTIA desde Safari o Chrome actualizado mediante HTTPS.
2. Crea el espacio de trabajo y el PIN administrativo.
3. En Ajustes, completa razón social, RFC o registro patronal, centro de trabajo, domicilio y contacto de privacidad.
4. Completa y valida los apartados de conservación, transferencias, limitación de uso, cambios al aviso y revocación biométrica.
5. Genera el aviso de privacidad. Revisa el contenido contra los tratamientos reales, la lista de proveedores, finalidades, plazos y procedimientos; conserva el documento final entregado.
6. Marca que el aviso se entregó sólo cuando realmente se haya puesto a disposición de cada empleado. El trabajador entra con su PIN y registra su propio acuse en Mi jornada.
7. En Personal, completa CURP y puesto/categoría de todos los trabajadores. No se permite marcar mientras falte esa ficha o acuse individual.
8. Actualiza contratos y reglamentos, define el procedimiento alternativo, capacita al personal, conserva evidencia y asigna responsable/frecuencia de respaldos.
9. Captura el total de personas por centro, revisa el calendario de implementación y documenta cualquier excepción por persona con evidencia. Configura modalidad presencial/teletrabajo y jornada diaria ordinaria. El cálculo de horas ordinarias/extraordinarias es una **estimación por jornada** y ahora integra sesiones nocturnas y descansos; debe conciliarse con contrato, distribución semanal, límites y nómina.
10. Prueba entrada, descansos, salida, aclaraciones, incidencias, registros alternativos, exportaciones, respaldo y restauración con datos ficticios antes de operar con datos reales.

## Datos biométricos y consentimiento

La identificación facial es **opcional**. Se procesa la cámara dentro del navegador, se compara el descriptor facial con la plantilla del empleado y no se guarda fotografía ni vídeo. La plantilla matemática se cifra en el almacenamiento del teléfono con una clave no exportable de Web Crypto. El alta exige el PIN individual, aviso de privacidad entregado, acuse individual y checkbox de consentimiento. El evento de consentimiento se incorpora a la bitácora.

La aplicación no tiene detección certificada de vida; una fotografía o una pantalla podrían engañar el reconocimiento. Por eso no debe utilizarse como único medio de identidad. El PIN permanece como alternativa. La empresa debe evaluar la necesidad, proporcionalidad y fundamento jurídico de tratar biometría sensible y puede desactivar por completo el reconocimiento facial.

## Límites técnicos que deben entenderse

1. **Reloj:** la hora se obtiene del reloj del dispositivo y se conserva la zona horaria y el desfase. Se bloquean marcaciones si el reloj retrocede respecto de la última marca, pero no existe sello de tiempo externo ni sincronización horaria confiable.
2. **Integridad:** la bitácora local es detectable ante alteraciones accidentales o cambios no coordinados; las claves y los datos viven en el mismo teléfono/navegador. No equivale a una firma electrónica avanzada, certificación externa ni garantía absoluta frente a un administrador del dispositivo o código malicioso.
3. **Almacenamiento:** el contenido de expedientes, marcaciones, aclaraciones, auditoría, plantillas faciales y bóveda de cumplimiento se cifra en IndexedDB local con claves no exportables. Para poder consultar y secuenciar jornadas, permanecen visibles metadatos mínimos de índice (UUID interno, día, tipo y hora); por tanto no se oculta todo patrón temporal. La clave vive en el mismo origen del navegador: el cifrado protege el almacenamiento local, pero no frente a código malicioso ejecutado en el mismo origen ni frente a una sesión ya desbloqueada. Protege el teléfono con bloqueo, limita el acceso y realiza respaldos.
4. **Dispositivo único:** no hay sincronización o conciliación multi-teléfono, ni una base central de varias sucursales. El respaldo es manual y local a archivo.
5. **Horas extra:** el cálculo mostrado es orientativo. No sustituye la determinación de nómina ni resuelve por sí solo jornadas mixtas/nocturnas, turnos rotativos, límites semanales, descansos o reglas convencionales.
6. **Biometría:** no hay liveness/detección certificada de vida. La precisión depende de cámara, iluminación, encuadre y condiciones reales.
7. **Protección de datos:** el software no sustituye el aviso de privacidad final, el consentimiento biométrico válido, la atención de derechos ARCO, contratos, reglamentos, medidas físicas/administrativas, respuesta a incidentes ni capacitación.
8. **Conservación:** el panel calcula el periodo mínimo de resguardo por persona y exige fecha efectiva de terminación antes de desactivar su cuenta. La regla mostrada es conservar durante toda la relación y al menos un año después de su terminación. No se borran automáticamente registros; el patrón debe revisar cualquier disposición posterior y conservar documentos sujetos a litigio o inspección.
9. **PWA/offline:** el modo offline se habilita tras una primera carga en línea y depende de que el navegador conserve su caché. Borrar datos del sitio puede eliminar la base de trabajo; los respaldos son indispensables.
10. **Legalidad:** la aplicación aporta controles y registros, pero no acredita por sí sola que una empresa esté en cumplimiento. Las exclusiones, categorías de empresa, contratos, turnos y reglas aplicables deben revisarse en cada centro de trabajo con asesoría laboral y de privacidad.

## Consideraciones de entrada en vigor

Las disposiciones del Registro Electrónico de Jornada entran en vigor el 1 de enero de 2027. El calendario de implementación por tamaño de centro y las excepciones se basan en las Disposiciones de carácter general publicadas en el DOF el 16 de diciembre de 2026. La clasificación de cada centro y la procedencia de cada excepción deben verificarse con el texto oficial y asesoría laboral. Texto oficial: https://sidof.segob.gob.mx/notas/docFuente/5807804.

## Validación técnica pendiente antes de publicar

- Ejecutar las pruebas automatizadas de IndexedDB/cifrado/respaldos y las pruebas reales en Safari iPhone y Chrome Android.
- Confirmar que el navegador permite almacenar y recuperar las claves CryptoKey no exportables en IndexedDB.
- Confirmar cámara, permiso, alta, rechazo de rostro distinto y fallback a PIN.
- Confirmar el funcionamiento offline después de la primera carga, incluyendo el motor y pesos del modelo facial.
- Probar registro alternativo, continuación de la secuencia y aclaración de un registro alternativo, incluyendo jornadas que cruzan medianoche.
- Probar exportación PDF/CSV/JSON con incidencias y jornadas incompletas.
- Probar respaldo y restauración en el mismo dispositivo y en otro dispositivo.
- Revisar el aviso de privacidad y el flujo de consentimiento con asesoría legal.
- Confirmar que el almacenamiento principal, el acceso administrativo y el uso compartido del dispositivo se adecuan al riesgo del centro de trabajo.

