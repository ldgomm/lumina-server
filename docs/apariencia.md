# Apariencia del portal y Wallet

El documento principal carga primero las hojas del módulo y al final las paletas, el material de Liquid Glass y los estilos de los componentes. Administración abre algunas vistas en un documento independiente: debe cargar el mismo tema una sola vez y seguir el selector del documento principal, también si el navegador bloquea el almacenamiento.

Las ventanas de Wallet se añaden al cuerpo del documento al abrirlas. Sus colores y los de sus controles se definen en `workspace-surfaces.css`. Los gráficos de los informes usan los mismos colores de texto, fondo y selección. Las imágenes de las tarjetas, sus muestras de color y los códigos QR conservan su diseño; las reglas de pantalla no se aplican a la impresión.

El registro por QR vive en el dominio público de Wallet. Comparte los archivos de apariencia con el portal; el gateway publica por GET únicamente los cuatro recursos que necesita. La preferencia se guarda por dominio. En **Sistema**, ambas páginas siguen el dispositivo. En la vista local, el enlace de registro usa un negocio de ejemplo.

Para revisar un cambio, abre Sucursales, edita un local y cambia el tema antes de cerrar. Prueba también el asistente de Promociones, la guía de precios de Contenido, un gráfico de Informes y el registro público en tamaño móvil. Comprueba que se mantengan el borrador y la selección, que los ejes se lean y que la muestra de la tarjeta no cambie de color.

En **Apariencia**, Color permite seguir el sistema o fijar Claro u Oscuro; Material ofrece Cristal, Teñido y Sólido. Cristal deja ver el color del fondo, Teñido aumenta el contraste y Sólido elimina la transparencia. Si el dispositivo reduce la transparencia, el panel muestra el acabado efectivo y conserva la preferencia para cuando cambie el ajuste.

El panel se abre con teclado, conserva el foco al cerrar y respeta el contraste y la transparencia reducida del dispositivo. Sin soporte para diálogos se conserva el selector de color nativo. Los accesos a servicios reutilizan las mismas lentes de color en Administración, Mi jornada y Mis servicios. El índice de Mis servicios enlaza solo los grupos que tienen elementos y refleja los permisos y el estado real del negocio.

En móviles se puede arrastrar la pestaña activa de la barra inferior hasta otro acceso. Soltar fuera o cancelar el gesto conserva la página. Los enlaces siguen funcionando con un toque y con el teclado. Con movimiento reducido se desactivan los reflejos dinámicos y las animaciones. Las barras flotantes desaparecen al imprimir.
