# Guías en una sola hoja A4

`generateDeliveryGuide` conserva la composición normal si ya cabe en una página. Si desborda, vuelve a componer con menor separación, altura de campos, espacio de firma y tamaño tipográfico. La descripción se integra junto al producto dentro de la misma celda y se ajustan los anchos de columna; todos los campos y productos se conservan. Una tercera densidad reduce un poco más los espacios antes de aplicar el ajuste final.

Para contenido extraordinariamente extenso, el último recurso dibuja el documento completo en un lienzo virtual continuo y aplica una transformación vectorial al flujo PDF para encajarlo dentro de A4. Se restaura el MediaBox a 210 × 297 mm y se dibuja el pie de página a tamaño normal. No se rasteriza, trunca ni elimina contenido. Este último ajuste reduce también la letra y el espacio físico de firma: una hoja tiene capacidad limitada y no se promete lectura cómoda con cantidades arbitrarias de texto. Las guías con pocos productos conservan su tamaño normal.

La firma, los campos vacíos para escritura manual, observaciones, cantidades, códigos y presentaciones se mantienen. No se cambia el guardado de guías ni se alteran PDFs previamente descargados: para obtener la nueva composición hay que volver a descargar.

Verificación: TypeScript y ESLint; `scripts/check-delivery-guide-fit.cjs` con guías vacías, de 1, 5, 13, 30, 100 y 300 productos, códigos largos y observaciones extensas. Cada salida tiene una página A4. Extracción con pypdf para comprobar que los identificadores siguen presentes, posiciones de caracteres con pdfplumber e inspección visual mediante Poppler. Los escenarios masivos requieren tolerancias de extracción proporcionalmente menores por su escala.
