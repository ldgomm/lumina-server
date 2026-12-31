# Lúmina 12.1.0

Cada revisión que el VPS activa recibe la siguiente versión en el manifiesto verificado. Un reintento conserva el número. En **Ayuda → Novedades** se muestran las áreas actualizadas. Para una versión mayor, sube la base en el portal y en los recursos de instalación de ambas aplicaciones y añade las notas de la versión.

Revisa la [guía de Lúmina 12](docs/lumina-12.md) para gestionar una baja, dar acceso al equipo, buscar una reserva, preparar la ficha de IA y comparar premios de Wallet.

La [guía de Lúmina 11](docs/lumina-11.md) muestra cómo ensayar una reserva de WhatsApp, ajustar las esperas de la IA, comprobar el envío a Google y verificar el chat web. En [Ayuda](https://lumina.premierdarkcoffee.com/help) cada cuenta encuentra guías y accesos según sus permisos.

La [guía de Lúmina 10](docs/lumina-10.md) explica cómo usar los controles Liquid Glass, encontrar tareas, configurar cupos y seguir una reserva desde WhatsApp hasta Google Calendar. También incluye los cambios de Solicitudes, la atención por chat web, los combos y Wallet.

En **Paquetes y servicios** puedes [preparar Lúmina IA](docs/lumina-ia.md#canales-y-tarifas) y consultar el consumo de WhatsApp y el chat web por separado. Las nuevas activaciones están disponibles sin cobro por ahora. Cualquier tarifa futura requerirá la aceptación del dueño.

El dueño ya puede [comparar promociones por sucursal y período](docs/lumina-wallet.md#resultados-de-las-promociones), consultar quién volvió en otro día y estimar cuánto costaron los premios. Una compra compartida se reparte entre las promociones aplicadas y se cuenta una vez en el total.

Antes de subir la meta de un premio, el dueño puede [ver cuántos clientes se verían afectados y respetar los canjes que ya ganaron](docs/lumina-wallet.md#subir-la-meta-de-un-premio). Caja, Lúmina Wallet y los pases de Apple y Google usan la meta que corresponde a cada tarjeta.

La Wallet vuelve a consultar las tarjetas al recuperar la conexión. Durante los últimos 14 días de acceso, permite renovar con un código de otro dispositivo vinculado. Consulta [cómo conservar el acceso](docs/lumina-wallet.md#antes-de-que-venza-el-acceso).

Los clientes pueden [instalar Lúmina Wallet](https://wallet.premierdarkcoffee.com/app/install) y [consultar sus tarjetas](https://wallet.premierdarkcoffee.com/app). La [guía para clientes y negocios](docs/lumina-wallet.md) explica el registro por QR, los beneficios, los avisos y el cambio de dispositivo.

En la versión 5.1.4, una misma tarjeta muestra [sellos, puntos y cashback](docs/lumina-wallet.md#cómo-se-elige-el-premio). En **Wallet → Mi tarjeta → Comparar promociones** puedes probar qué premio destaca para cada saldo en Apple y Google, y simular un canje sin registrar movimientos.

[Instala Lúmina Digital para tu negocio](https://lumina.premierdarkcoffee.com/install) y consulta el [Centro de avisos](https://lumina.premierdarkcoffee.com/notifications) desde la campana. La [guía de la aplicación](docs/lumina-5.md) explica los permisos, los filtros y el funcionamiento sin conexión. Las cuentas de agencia también pueden consultar [Finanzas](docs/finanzas.md).

## Publicar Lúmina

El VPS de Lúmina sigue los avances de `ldgomm/lumina-server:main` desde la revisión verificada. Para publicar, envía la revisión comprobada a GitHub por avance directo. El servidor exige un árbol limpio y verifica la revisión exacta, las pruebas del portal y de Wallet, PostgreSQL, el respaldo restaurado y el candidato antes del cambio. La publicación se comprueba por HTTPS en el portal y en Wallet.

El VPS consulta GitHub cada cinco minutos. Solo acepta avances de historial y conserva los trabajos divergentes. Si faltan bytes para los 7 GiB del preflight, recupera espacio automáticamente del mismo disco. Empieza con la caché Docker de más de 24 horas y continúa, si hace falta, con paquetes APT descargados, cachés de compilación Docker y Gradle, y etiquetas de imágenes retiradas de pruebas aisladas. Para las pruebas del archivo histórico de Lúmina exige el comprobante HTTPS, el resultado verificado y la huella exacta de la imagen. Conserva las dos últimas pruebas históricas por ubicación, las bases de datos, los volúmenes y los respaldos. Cuando necesita más espacio, comprueba que las bibliotecas generadas tengan copias idénticas y que tanto la distribución de Gradle como las dos herramientas de Kotlin coincidan con sus huellas y sigan disponibles antes de retirarlas. Mide los bytes libres después de cada etapa. Si un despliegue automático falla, registra la causa y espera un commit nuevo o un reintento manual.

En el VPS, consulta el seguimiento con `systemctl status lumina-seguir-main.timer` y los últimos resultados con `journalctl -u lumina-seguir-main.service`. La confirmación de GitHub por sí sola no certifica qué revisión atiende el portal.

Para preparar el siguiente instalador, desde una rama de lanzamiento limpia y validada, ejecuta `python3 scripts/release/package_update.py ~/Downloads/lumina_VERSION.sh`. La plantilla, la política de limpieza y la tarea del VPS quedan versionadas con el proyecto.

Business administration has one searchable directory with consistent lifecycle counts, direct access to pending work and teams, and native state choices with clear consequences. Local work summaries remain available when Wallet account retrieval fails. [Business workspace and validation](docs/lumina-business-workspace-v074.md).

Paused, suspended, closed and archived businesses leave active work queues. Requests and visits remain available in a clearly labeled, read-only history; restoration preserves their last stage. Existing archived records are corrected without changing stored work. [Business state and work history](docs/lumina-work-lifecycle-v073.md).

Daily notices keep their filters when marked seen and can be marked new again by the same person. Recording visits are grouped by Ecuador day, with clear times, locations and private calendar downloads. [Daily workflow and validation](docs/lumina-daily-work-v072.md).

Every service shows its effective business state. Owners can see the reason for a block and their next steps; collaborators see only assigned areas. Reactivation preserves the original activation choices, grants and Wallet identity. [Service status and validation](docs/lumina-service-status-v071.md).

Agency administration now manages business lifecycle and collaborator access through dedicated routes with the real administrator identity. Deletion is recoverable and preserves Wallet links and history. [Administration update and validation](docs/lumina-administration-v070.md).

Collaborator activation matches the cedula and phone assigned by the owner. Existing email-based administrators add a cedula to the same account. [Identity access update](docs/lumina-identity-access-v069.md). Business accounts, private content files with versioned review, useful notices and comparable metrics. [Installation and validation](docs/lumina-operations-v068.md). [Installed Wallet continuity](docs/wallet-continuity-v068.md). [Social API readiness](docs/social-sync-readiness-v068.md).

Open `/` for the agency website, `/login` for account entry and `/services` to review assigned services. Only the owner manages activation. Reading these pages never activates a service or changes a Wallet connection.

# loyalty

Lúmina Digital integra la agencia y los módulos de contenido y fidelización. La cuenta, permisos y contratación se administran desde Lúmina.

Antes de abrir al público, seguir [la preparación y validación de producción](docs/production/README.md). La producción utiliza bases, claves y dominios persistentes fuera del checkout; no se actualiza reiniciando el entorno de pruebas. Cambios de esta versión: [Mi cuenta y continuidad de Wallet](docs/lumina-cuenta-produccion-v055.md).

This project was created using the [Ktor Project Generator](https://start.ktor.io).

Here are some useful links to get you started:

* [Ktor Documentation](https://ktor.io/docs/home.html)
* [Ktor GitHub page](https://github.com/ktorio/ktor)
* [Ktor Slack chat](https://app.slack.com/client/T09229ZC6/C0A974TJ9). [Request an invite](https://surveys.jetbrains.com/s3/kotlin-slack-sign-up).

## Features

Here's a list of features included in this project:

| Name | Description |
|------|-------------|

## Building & Running

To build or run the project, use one of the following tasks:

| Task              | Description       |
|-------------------|-------------------|
| `./gradlew test`  | Run the tests     |
| `./gradlew build` | Build the project |
| `./gradlew run`   | Run the server    |

If the server starts successfully, you'll see the following output:

```
2024-12-04 14:32:45.584 [main] INFO  Application - Application started in 0.303 seconds.
2024-12-04 14:32:45.682 [main] INFO  Application - Responding at http://0.0.0.0:8080
```

<!-- loyalty-v008 -->

## Loyalty: entorno local completo

Desde `~/Downloads`, ejecuta `bash loyalty_continuar_v008.sh`. El proyecto de destino es `/Users/ldgomm/Developer/pdc/sales/loyalty`.

El instalador corrige las referencias al paquete `com.premierdarkcoffee.loyalty`, restaura las pruebas e incorpora Docker/PostgreSQL, configuración privada, accesos y HTTPS. Conserva tu código y formato fuera de los cambios indicados. Crea un commit local después de las pruebas completas y Docker/gateway aprobados; después intenta HTTPS. Siempre guarda el resultado de la ejecución y el mismo script en un ZIP de Downloads. No hace push.

- Vista de avances: `http://localhost:8097/preview`.
- Administrador: `http://localhost:8097/platform`.
- Negocio/caja: `http://localhost:8097/`.
- Credenciales privadas: `.local-staging/access.html`.
- Configuración del entorno: `.env`, creada con claves aleatorias y conservada al repetir.
- Configuración Apple/Google: `.env.wallet`.
- Guía de Wallet: `.local-wallet/guide.html`, disponible después de aprobar HTTPS.

El registro del cliente no tiene contraseña. El QR del negocio abre el formulario y después permite añadir la tarjeta al teléfono cuando el proveedor esté configurado. Las tarjetas no se consideran verificadas hasta probar instalación y actualización real en iPhone/Android.

Loyalty usa su propia base y volumen Docker; no importa automáticamente datos ni credenciales de Comeback. Conservar el proyecto anterior permite una futura migración explícita si se necesita. El nombre interno `comeback_migrations` y los identificadores de pases se mantienen para preservar compatibilidad; todas las declaraciones Kotlin usan el paquete Loyalty.

Consulta `docs/local-v008.md` para los comandos de administración y las verificaciones.

<!-- loyalty-v040 -->

## Administración integral v040

La entrega actual incorpora un centro de control para dueño y plataforma, directorio editable de sucursales, filtros y permisos de equipo, actividad conectada a los informes, ficha con cambios protegidos y una cuenta más clara.

Desde Downloads: `bash loyalty_administracion_v040.sh`. Requiere v039. Se aplican los cambios sobre el código existente, respetando reformateos equivalentes de IntelliJ; se comprueban pruebas, Docker y gateway antes del commit local. HTTPS se valida aparte. El resultado y el mismo instalador se guardan en un ZIP de Downloads.

Consulta [la guía de Administración v040](docs/administracion-v040.md) para conocer los cambios de cada sección, la validación y los límites de los informes.


Lúmina v003 / Loyalty v042: contenido compartido entre plataformas y acceso único a Wallet. Consulta [la guía de actualización](docs/lumina-contenido-acceso-unico-v042.md).


Actualización Lúmina v007 / Loyalty v046: [Contenido independiente y límites de acceso](docs/lumina-contenido-accesos-v046.md). Incluye solicitudes simplificadas, consulta administrativa de solo lectura y resultado único en Terminal.

### Lúmina v009 / Loyalty v048

Catálogo guiado en tres pasos y administración central en Lúmina. Wallet mantiene las herramientas de fidelización; paquetes, equipo, cuenta e informes se gestionan desde el portal. Ver [guía de actualización](docs/lumina-gestion-v048.md).


### Lúmina v010 / Loyalty v049

Inicio con pendientes y accesos directos, solicitudes con teléfono, navegación de dimensiones compartidas, catálogo más compacto y redes de Lúmina. Conserva el motor y las conexiones Wallet. [Guía de actualización](docs/lumina-sencilla-v049.md).

### Lúmina v011 / Loyalty v050

Equipo con búsqueda, estados, permisos claros, historial y protección ante formularios antiguos. Baja inmediata incluso si Wallet no responde, recuperación de acceso con permisos vigentes y vista de consulta sin edición. Revisión de los flujos de solicitudes, contenido, métricas, paquetes y administración. [Guía y alcance de la revisión](docs/lumina-equipo-v050.md).

### Lúmina v022 / Loyalty v061

Teléfono para colaboradores y clientes Wallet, alta más clara, contacto editable según permisos y corrección del acceso a Caja desde la ficha. [Guía de actualización](docs/lumina-contacto-simple-v061.md).

### Lúmina v023 / Loyalty v062

Pendientes completos, agenda por próximas visitas e historial, solicitudes con filtros y totales, y buscador de secciones. Conserva roles y conexiones Wallet. [Guía de actualización](docs/lumina-jornada-simple-v062.md).

### Lúmina v024r1 / Loyalty v063

Ficha de solicitud con siguiente paso, archivos y revisión clara; recuperación de formularios y protección ante versiones antiguas; resultados de visitas visibles. [Guía de actualización](docs/lumina-entregas-claras-v063.md).

La revisión r1 corrige una prueba que confundía un identificador con una fecha. Comprueba los recuentos y la agenda real, conserva las mejoras v024 y exige las 315 pruebas completas antes de continuar la instalación.
