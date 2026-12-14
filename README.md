# ParkFlow Pro — Sistema Responsive de Parqueadero de Carros

Aplicación web full-stack **responsive** (celular, tablet y computadora) para gestionar ingresos, fotografías de vehículos, placas, datos del propietario, turnos diurno y nocturno, tarifas mixtas, pagos con recibo QR, roles (RBAC) e idioma bilingüe (**Español / Inglés**).

## Características Principales
- **Responsive Multi-dispositivo:** Navegación lateral en escritorio, diseño adaptable en tablet y barra inferior móvil con captura de cámara trasera (`capture="environment"`).
- **Mapa Visual del Parqueadero:** 24 celdas organizadas en Zonas A (Cubierta), B (Estándar) y C (EV / Piso 2) con miniaturas reales de los carros estacionados, placa, estado y tarifa en tiempo real.
- **Registro de Llegadas con Foto:** Subida de fotografía real (cámara móvil o galería) o galería de referencia rápida, placa normalizada, datos del vehículo y ficha completa del dueño.
- **Turno Diurno (06:00–18:00) y Turno Nocturno (18:00–06:00):**
  - Motor de liquidación minuto a minuto que divide automáticamente estadías mixtas entre horas diurnas y nocturnas, con periodo de gracia y tope máximo nocturno.
  - Consola de relevo de turno con arqueo de caja (efectivo vs recaudo digital) y notas de entrega.
  - Alternancia visual **Modo Día (Claro) / Modo Noche (Oscuro)**.
- **Bilingüe ES / EN:** Cambio instantáneo en toda la interfaz.
- **Roles con Seguridad Real (RBAC):**
  - **Administrador (`admin@parkflow.app` / `Admin123!`)**: Control total, tarifas día/noche, celdas, usuarios, exportación CSV y auditoría.
  - **Operador Diurno (`operador@parkflow.app` / `Operador123!`)** y **Operador Nocturno (`noche@parkflow.app` / `Noche123!`)**: Check-in con foto, mapa, cobros, recibos imprimibles, salidas y relevos de turno.
  - **Cliente (`cliente@parkflow.app` / `Cliente123!`)**: Consulta su vehículo (`KLM-482`), foto, ubicación, costo en vivo, pago digital y recibos.

## Arquitectura y Base de Datos
- Documentación completa y consejos de arquitectura: [`docs/ARQUITECTURA_Y_BD.md`](./docs/ARQUITECTURA_Y_BD.md)
- Esquema PostgreSQL 16+ de producción (con RLS e índices parciales): [`database/schema.postgres.sql`](./database/schema.postgres.sql)
- Persistencia local inmediata sin configuración externa mediante **SQLite ACID (`node:sqlite`)** en `data/parkflow.db`.

## Ejecución Local
```bash
npm install
npm run dev
```
Abrir `http://localhost:3000`.

## Pruebas y Build
```bash
npm run typecheck
npm test
npm run build
```
