# Portada v2 (rama `claude/portada-v2`, sin PR hasta que se pida)

Cambios: título y buscador arriba, atajos, cabecera de una fila con menú, zonas en mosaico, «Próximamente» cerrado, acento terracota, línea de prueba social con datos reales, categorías con íconos SVG (4 por fila), eventos en una sola sección, fondos alternados, pie en columnas, ayudas del registro.

## Por confirmar
- **Foto de fondo de Querétaro:** no hay imagen. Espacio listo: definir `--hero-foto:url(img/portada.webp)` en `.hero` (WebP ligero, libre de derechos y con permiso).
- **Imágenes de eventos:** la base no tiene campo de imagen; hoy se muestra la fecha grande.
- **Textos de ayuda del registro** (nombre sin todo en mayúsculas, logo cuadrado): revisar redacción.

## Decisiones
- La línea de prueba social solo sale con 3 negocios o más y sale de la base.
- Eventos que empezaron antes de hoy no salen en la portada (siguen en la agenda).
- Sin SQL.
