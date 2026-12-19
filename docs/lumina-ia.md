# Lúmina IA

El dueño abre **Mis servicios → Preparar Lúmina IA** y escribe sus productos o servicios, precios, horarios, ubicación, tono y casos que requieren atención personal. El formulario guarda un borrador en el negocio mientras escribe. Al volver desde otro dispositivo, el dueño recupera ese borrador o la última ficha enviada. **Enviar a Admin** confirma la recepción y muestra el estado **En revisión de Admin**.

En **Mi jornada** y **Mis servicios**, el aviso de Lúmina IA aparece antes de Wallet y de las promociones. Si Admin pide cambios, **Corregir ficha** abre los datos guardados y la observación. Tras la aprobación, el aviso indica si le toca actuar a Lúmina o al negocio.

Admin abre **Solicitudes**, elige la pestaña **IA** y pulsa **Revisar ficha** para aprobarla o pedir cambios. Si el dueño está editando un borrador, Admin sigue viendo el último envío. La aprobación habilita la conexión de WhatsApp. El dueño también puede probar una pregunta en el panel cuando Lúmina haya configurado el proveedor de IA.

Al abrir el título de una solicitud, el negocio y Lúmina pueden responder en la misma conversación. Si un mensaje requiere respuesta, la bandeja muestra a quién le toca responder. A las 24 horas aparece el aviso **Sin respuesta**. Cada parte puede archivar la conversación, moverla a su papelera o restaurarla. Una respuesta nueva devuelve las conversaciones archivadas a la bandeja.

Al actualizar desde 4.1.0, las fichas con productos o servicios guardados aparecen en revisión. Los formularios vacíos siguen como borradores. Las líneas que ya habían atendido conservan su configuración y su estado de respuestas. Un envío que nunca llegó al servidor carece de un registro para recuperar.

## Panel de la agencia

En **Servicios → Lúmina IA** (`/admin/assistant`), busca el negocio por nombre o número de WhatsApp. La lista incluye las fichas enviadas y muestra el estado registrado de cada línea, cuántos chats están con el equipo y los dos plazos configurados por el negocio. Una ficha aprobada puede estar pendiente de conexión.

En **Ver mensajes**, elige el número o identificador del cliente. Puedes filtrar por quién atiende y recorrer las conversaciones anteriores. El historial muestra los mensajes que guardó Lúmina para esa línea, incluidos los de la IA, equipo y recordatorios de Agenda. Las intervenciones desde el celular pueden registrar la pausa sin aportar el texto. Pulsa **Actualizar** para consultar la situación más reciente.

La cuenta regresiva toma la hora del servidor. Al vencer un plazo, el panel indica si se necesita un nuevo mensaje o una actualización del estado. Una pausa sin temporizador indica retorno manual. La agencia tiene acceso de lectura, sin permisos para escribir por el negocio, cambiar sus preferencias ni reactivar una conversación. El dueño y el equipo conservan sus controles en `/assistant`. Las revisiones y las activaciones se tramitan en **Solicitudes → IA**.

## Conexión de la agencia

La instalación necesita una aplicación de Meta habilitada para incorporar negocios externos con WhatsApp Cloud API y Embedded Signup v4. En Facebook Login for Business autoriza el dominio del portal y la URL HTTPS `https://lumina.premierdarkcoffee.com/assistant/connect`, con inicio de sesión mediante el SDK de JavaScript. Configura el producto WhatsApp Cloud API y los permisos de administración y mensajería de WhatsApp que correspondan a tu aplicación. Completa la revisión y el acceso avanzado para operar con clientes externos. [Implementación oficial de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation/)

Añade estos valores como cadenas al objeto privado `portal` de `/etc/lumina/production.json`. Guarda la configuración antes de desplegar si quieres conectar el primer número al terminar. Si la añades después, reinicia el servicio del portal activo con el procedimiento de tu instalación para que cargue los valores nuevos. En desarrollo, el proceso también puede leerlos desde el entorno.

| Variable | Valor |
| --- | --- |
| `LUMINA_META_APP_ID` | ID de la aplicación de Meta de Lúmina |
| `LUMINA_META_CONFIG_ID` | ID de su configuración de Embedded Signup |
| `LUMINA_META_APP_SECRET` | Secreto de la aplicación |
| `LUMINA_META_VERIFY_TOKEN` | Token aleatorio privado, idéntico al configurado al verificar el webhook |
| `LUMINA_META_GRAPH_VERSION` | Versión de Graph API. El valor predeterminado es `v27.0` |
| `LUMINA_AI_API_KEY` | Clave del proyecto de OpenAI que utilizará Lúmina |
| `LUMINA_AI_MODEL` | Modelo habilitado para ese proyecto que admita Responses API y salidas estructuradas |

Configura `https://lumina.premierdarkcoffee.com/integrations/whatsapp/webhook` como callback. Suscribe los campos `messages`, `account_update`, `smb_message_echoes`, `smb_app_state_sync` e `history` en Meta. En el alta de líneas de la aplicación móvil se solicitan las sincronizaciones que exige Meta. Lúmina usa los mensajes nuevos para la atención y descarta el contenido de los webhooks de historial y contactos. [Alta de números que ya usan la aplicación de WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users)

## Activación de un negocio

1. Con la ficha aprobada, el dueño pulsa **Conectar mi WhatsApp**. En Meta elige su cuenta y su número, concede el acceso y pulsa **Finalizar**. Si Meta devuelve únicamente la cuenta autorizada, escribe tu número con el código de país. Lúmina comprueba que la línea pertenece a esa cuenta. La disponibilidad de usar a la vez la aplicación móvil y Cloud API depende de la elegibilidad de esa línea en Meta.
2. Lúmina muestra el número devuelto por Meta. El dueño pulsa **Completar conexión**. Si es una línea nueva que necesita registro, introduce el PIN de seis dígitos que conservará para la verificación en dos pasos.
3. El dueño pulsa **Activar respuestas**. Puede pausar la atención, renovar su autorización o desvincular la línea desde el mismo panel. Cada empresa tiene una línea. Los acuerdos comerciales se gestionan aparte.
4. Cuando veas **Respuestas activas**, usa **Abrir chat de WhatsApp** o escribe desde un segundo teléfono al número del negocio. Pregunta algo que conste en la ficha, por ejemplo el horario. Pide hablar con una persona para comprobar la bandeja. Puedes consultar los datos con **Ver ficha aprobada**. Para cambiarlos, elige **Editar ficha**. La edición parte de los datos guardados y mantiene la aprobación. Los cambios se usan en las respuestas al pulsar **Guardar cambios**.

## Precios en el chat

En **Editar ficha**, usa una línea por producto o servicio. Incluye la presentación, la moneda y las condiciones. Un ejemplo ficticio de formato es `Servicio básico | desde USD 12.50 por sesión`. Para dos presentaciones del mismo producto, escribe un nombre distinto en cada línea. **Precios detectados** muestra las opciones identificadas en el último borrador guardado. Si dos precios se contradicen bajo el mismo nombre, corrige la ficha antes de publicarla. Comprueba los importes y pulsa **Guardar cambios** para actualizar una ficha aprobada.

Prueba desde el chat con «¿Qué precios tienen?», «Aquí mismo» y el nombre de una opción. Cada página muestra hasta ocho precios y se avanza con «más». Si falta un importe, el cliente puede escribir «asesor» para pedir atención personal. Una regla expresa de derivar las consultas de precios al equipo tiene prioridad. Si una pregunta interrumpe la confirmación de una reserva en Agenda, se vuelve a mostrar el resumen antes de aceptarla.

## Atención personal

En **Lúmina IA → Atención personal**, pulsa **Reactivar IA** junto al número para que el asistente conteste el próximo mensaje. Si el chat cambió desde que abriste la lista, revisa la última actividad antes de volver a pulsar. El dueño gestiona los permisos de consulta y respuesta en **Equipos y roles → Lúmina IA**.

Para automatizarlo, el dueño elige una espera en **Reactivar la IA tras responder el equipo** y pulsa **Guardar**. Cada negocio empieza con **Solo con el botón**. El ajuste se aplica a las próximas respuestas del equipo y no libera chats anteriores. Puedes elegir 5, 10, 15, 30, 60 o 120 minutos. Cambiar el plazo también ajusta los temporizadores ya iniciados. Volver a **Solo con el botón** los cancela.

El plazo empieza cuando WhatsApp acepta la respuesta enviada desde Lúmina o cuando Meta informa de la intervención desde el celular. Con cada intervención se cuenta de nuevo. Si el cliente escribió al final, su consulta sigue visible. Transcurrida la espera, la IA responde cuando llegue otro mensaje. No se envían mensajes al cumplirse el plazo ni se contestan mensajes antiguos.

Cuando el cliente pide una persona, espera la respuesta del equipo. Las solicitudes de mesa pendientes, los archivos y los envíos que requieren revisión quedan en modo manual. Para las consultas que la IA dejó sin resolver sin intervención del equipo se mantiene el ajuste independiente de **Preferencias de atención**.

La ficha y las conversaciones se identifican por negocio y número receptor. Los tokens de cada negocio se cifran con la clave privada existente del portal. Los mensajes firmados se guardan antes de confirmar su recepción a Meta. Si se interrumpe un envío y se desconoce su resultado, queda en revisión para evitar duplicarlo.
