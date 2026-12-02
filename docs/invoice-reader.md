# Importación de comprobantes para una venta

El formulario de análisis por venta incorpora «Rellenar desde una factura». Hay tres destinos: factura de venta, compra del proveedor y gasto. Se lee un archivo, se revisan emisor/comprador, número, fecha, importes, productos y advertencias, y se aplica una selección a líneas nuevas o existentes. No se guarda hasta pulsar Guardar venta. Todos los campos permanecen editables.

## PDF e imágenes

POST `/api/invoice-reader` utiliza AI SDK 7.0.187 y el modelo con visión y entrada de archivos `google/gemini-2.5-flash-lite`, mostrado en la incorporación de créditos gratuitos de esta cuenta. `HST_INVOICE_MODEL` permite cambiarlo en servidor. Autenticación mediante OIDC de la instalación de Vercel; no se crea ni expone una clave en el navegador. Extracción estructurada con esquema Zod: emisor y comprador separados, número y fecha, productos, cantidades, precios sin IVA, descuentos, total neto de línea, tarifa e importe IVA y desglose global. Los campos desconocidos son null; la respuesta se valida antes de mostrarse.

Se admiten PDF, PNG, JPEG y WEBP hasta 3 MB y hasta 10 páginas PDF. Se valida la firma binaria; PDF dañado/protegido se rechaza. Los datos del archivo son contenido no confiable: no hay herramientas ni navegación que puedan ejecutar instrucciones del documento. Los archivos se procesan en memoria y se envían al servicio de IA, sin almacenarlos como adjuntos de la aplicación. No se activa telemetría de prompts. Los servicios externos pueden aplicar sus propias políticas de tratamiento de datos.

GET devuelve disponibilidad, sin saldo ni credenciales. La cuenta conectada devolvió saldo cero al preparar la función. La pantalla de AI Gateway ofrece créditos gratuitos de USD 5/mes para un conjunto de modelos y pide verificar una tarjeta; la aplicación no compra créditos ni configura recargas. Se configuró un presupuesto preventivo del proyecto de USD 1/mes (límite de plataforma blando, puede excederse por la última solicitud). La lectura real depende de que el propietario habilite los créditos. No se presenta un resultado simulado cuando el proveedor no está disponible.

Además del presupuesto existe una cuota compartida en Postgres: 20 lecturas/día UTC y 5/hora por IP cifrada con hash y secreto del servidor. El reclamo es transaccional bajo bloqueo. También se limita a una solicitud de modelo por lectura, sin reintentos automáticos, 12.000 tokens de salida y 100 segundos. La tabla y función son exclusivamente de service_role, con RLS y permisos retirados a public/anon/authenticated. El endpoint conserva el modelo de acceso del panel solicitado por el propietario.

## XML SRI sin IA

XML de factura o autorización con CDATA se interpreta directamente en el navegador mediante DOMParser. No consume créditos ni envía el archivo al lector remoto. Se rechazan DTD/entidades y archivos con varias autorizaciones. Se leen los campos explícitos estándar del SRI, incluidos impuestos de código IVA 2; no se convierten otros impuestos en IVA.

## Costos y cantidades

Se usa precio efectivo después del descuento: total neto de línea dividido entre cantidad. Solo se sugiere asociación automática para nombres y especificaciones normalizados idénticos y unidad de comparación igual. Las asociaciones parciales se eligen manualmente. Al aplicar una compra a una línea existente se conservan la cantidad vendida y su precio de venta; el emisor de compra rellena proveedor, referencia y fecha. Al aplicar una venta se actualizan sus cantidades y precios y se conservan sus costos. Cajas y unidades con contenido explícito se convierten dentro de la misma unidad base. Unidades distintas exigen revisión; no se adivinan conversiones.

El crédito IVA elegible se deja vacío para confirmación. Solo se infiere tarifa uniforme si el desglose explícito tiene una base única que cubre y coincide con todo el subtotal y con las líneas. Con mezclas o datos ambiguos no se distribuye IVA global automáticamente. Incongruencias de subtotales, precios, descuento y total generan advertencias. No se convierten monedas. La misma huella SHA256 y destino no se aplican dos veces.

Los comprobantes aplicados se conservan dentro de `payload.sources` del análisis (metadatos y lectura, no archivo). El informe PDF muestra emisor/RUC y totales de cada documento completo como referencia, separados del IVA y costo asignados a esta venta. No se duplica caja ni se crea una factura SRI. Las cantidades de compra sobrantes no aumentan el costo de esta venta.

Pruebas: `scripts/check-invoice-import.cjs`, `scripts/check-invoice-reader-limits.cjs` (PGLITE_MODULE opcional), flujo de navegador con XML de venta y compra y persistencia del análisis, validación de PDF descargado y TypeScript/ESLint/compilación. La lectura por IA debe probarse con un archivo real de prueba una vez que haya créditos disponibles.
