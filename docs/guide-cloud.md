# Guías sincronizadas

La API `/api/delivery-guides` conserva guías, destinos, vehículos y perfiles en Supabase. Solo el servidor tiene permisos de tabla/RPC. El contador central se bloquea durante cada guardado: crear asigna número, editar/reintentar conserva el número. Guardar y descargar usan el mismo documento. Si no hay conexión, no se fabrica un número local ni se informa que el documento se guardó.

Al abrir un navegador con el catálogo antiguo se copia una reserva local y se importan sus registros sin sobrescribir ediciones ya existentes en la nube. El máximo contador local se usa como piso. Los números antiguos libres se conservan; los duplicados de otros dispositivos se reasignan y conservan `previousNumber` visible en el historial. El original local queda en `hst.delivery-guides.v1.backup`. Un caché nuevo indica `cloudSynced` para evitar reimportaciones. Los registros exclusivos de un dispositivo solo se pueden recuperar cuando ese navegador abre la versión nueva; abrir primero la computadora que tenga el historial mayor permite establecer su contador antes de emitir más guías.

Se envían únicamente los registros modificados, por lo que guardar un destino desde un navegador desactualizado no borra los vehículos ni las guías de otro. Al volver a la pestaña y con «Actualizar historial y destinos» se recupera el catálogo compartido sin cambiar el formulario abierto. No se añade borrado de registros.

«Subir XML de factura» lee el XML nativo del SRI localmente (incluido el sobre de autorización), rellena código, producto, descripción disponible y cantidad, y copia factura/orden. No importa precios. Si ya existen productos pide confirmar su reemplazo; XML inválido o sin cantidades no modifica la guía. TSV y entrada manual siguen como alternativas.

Verificación: `scripts/check-guide-cloud.cjs` prueba piso de numeración, colisiones heredadas, guardado concurrente, reintentos, conservación de ediciones, catálogos y permisos. TypeScript, ESLint y prueba de navegador cubren carga XML, guardado/lectura desde otra pestaña y PDF numerado.

