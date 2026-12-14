# ParkFlow Pro — Arquitectura de Software y Modelo de Base de Datos

## 1. Arquitectura de Software Óptima: Modular Clean Architecture (Full-Stack Next.js)

Para un sistema de parqueadero responsive (celular, tablet y computadora) con operaciones en tiempo real, cobros exactos por turno diurno/nocturno, fotografías de vehículos y control de acceso por roles (RBAC), la arquitectura óptima es una **Arquitectura Limpia Modular (Hexagonal / Capas)** sobre **Next.js App Router + TypeScript + API REST + Base de Datos Relacional ACID**.

### Diagrama de Capas

```mermaid
flowchart TB
    subgraph Presentation["1. Capa de Presentación (Responsive UI: Mobile / Tablet / Desktop)"]
        UI["Next.js App Router + React + Tailwind CSS"]
        I18N["Motor i18n Bilingüe (ES / EN)"]
        THEME["Modo Turno & Tema (Día Claro / Noche Oscuro)"]
        CAM["Captura de Foto Móvil / Subida de Imagen"]
    end

    subgraph API["2. Capa de Interfaces / API REST"]
        AUTH_API["/api/auth/* (Sesiones HttpOnly + RBAC)"]
        PARK_API["/api/spots, /api/sessions, /api/uploads"]
        PAY_API["/api/sessions/[id]/quote & /pay"]
        SHIFT_API["/api/shifts, /api/tariffs, /api/users"]
    end

    subgraph Application["3. Capa de Aplicación (Casos de Uso)"]
        UC1["CheckInVehicleUseCase"]
        UC2["CalculateSplitShiftFeeUseCase"]
        UC3["ProcessPaymentAndExitUseCase"]
        UC4["ShiftHandoverUseCase"]
    end

    subgraph Domain["4. Capa de Dominio (Lógica Pura Sin Dependencias)"]
        ENT["Entidades: Vehicle, Owner, Spot, Session, Shift, Payment"]
        TARIFF["Motor de Tarifas Diurno/Nocturno (Cálculo minuto a minuto)"]
        RBAC["Matriz de Permisos (ADMIN / OPERATOR / CUSTOMER)"]
        REPO_IF["Interfaces de Repositorio (IParkingRepository)"]
    end

    subgraph Infrastructure["5. Capa de Infraestructura (Adaptadores Intercambiables)"]
        SQLITE["SQLite ACID (Ejecución local inmediata con node:sqlite)"]
        PG["PostgreSQL 16+ / Supabase (database/schema.postgres.sql)"]
        STORAGE["Storage de Fotos (/public/uploads -> S3 / R2 / Blob en prod)"]
        CRYPTO["Seguridad: scrypt + HMAC-SHA256 HttpOnly Cookies"]
    end

    Presentation --> API
    API --> Application
    Application --> Domain
    Application --> Infrastructure
    Infrastructure -. implementa .-> REPO_IF
```

---

## 2. Modelo Entidad-Relación (ERD) de la Base de Datos

El modelo está diseñado en **Tercera Forma Normal (3FN)** garantizando integridad referencial, auditoría contable y cero duplicidad de carros o celdas ocupadas.

```mermaid
erDiagram
    USERS ||--o{ SHIFTS : "opera (operator_id)"
    USERS ||--o{ VEHICLE_OWNERS : "cuenta cliente (user_id)"
    USERS ||--o{ PARKING_SESSIONS : "registra ingreso/salida"
    USERS ||--o{ PAYMENTS : "procesa cobro"
    USERS ||--o{ AUDIT_LOGS : "audita"

    VEHICLE_OWNERS ||--o{ VEHICLES : "posee"
    VEHICLES ||--o{ PARKING_SESSIONS : "ingresa"
    PARKING_SPOTS ||--o{ PARKING_SESSIONS : "ocupa"
    SHIFTS ||--o{ PARKING_SESSIONS : "turno ingreso/salida"
    PARKING_SESSIONS ||--o{ PAYMENTS : "genera recibo"
    SHIFTS ||--o{ PAYMENTS : "recauda en caja"

    USERS {
        bigint id PK
        text email UK
        text password_hash
        text full_name
        text phone
        text document_id UK
        text role "ADMIN | OPERATOR | CUSTOMER"
        text preferred_locale "es | en"
        boolean is_active
    }

    VEHICLE_OWNERS {
        bigint id PK
        bigint user_id FK
        text full_name
        text document_id
        text phone
        text email
    }

    VEHICLES {
        bigint id PK
        text plate UK
        bigint owner_id FK
        text brand
        text model
        text color
        text vehicle_type "SEDAN | SUV | PICKUP | HATCHBACK | EV | MOTORCYCLE"
        text image_url
    }

    PARKING_SPOTS {
        bigint id PK
        text code UK "A-01 .. C-08"
        text zone "A | B | C"
        smallint floor_level
        text spot_type "STANDARD | COVERED | EV | VIP | ACCESSIBLE"
        text status "AVAILABLE | OCCUPIED | RESERVED | MAINTENANCE"
    }

    SHIFTS {
        bigint id PK
        text shift_type "DAY | NIGHT"
        bigint operator_id FK
        timestamptz opened_at
        timestamptz closed_at
        numeric opening_cash
        numeric closing_cash
        numeric expected_cash
        text status "OPEN | CLOSED"
        text handover_notes
    }

    TARIFF_CONFIGS {
        bigint id PK
        text vehicle_type UK
        numeric day_hourly_rate
        numeric night_hourly_rate
        numeric night_flat_cap
        integer grace_minutes
        integer billing_increment_minutes
        smallint day_start_hour
        smallint night_start_hour
    }

    PARKING_SESSIONS {
        bigint id PK
        text ticket_code UK
        bigint vehicle_id FK
        bigint spot_id FK
        bigint entry_shift_id FK
        bigint exit_shift_id FK
        text entry_photo_url
        timestamptz entry_time
        timestamptz exit_time
        text entry_shift_type "DAY | NIGHT"
        text status "PARKED | PAID | COMPLETED | CANCELLED"
        integer day_minutes
        integer night_minutes
        numeric total_amount
    }

    PAYMENTS {
        bigint id PK
        text receipt_number UK
        bigint session_id FK
        bigint shift_id FK
        bigint processed_by FK
        numeric amount
        text method "CASH | CARD | TRANSFER | QR_DIGITAL"
        timestamptz paid_at
    }
```

---

## 3. Roles y Permisos (RBAC)

| Funcionalidad | Administrador (`ADMIN`) | Operador (`OPERATOR`) | Cliente (`CUSTOMER`) |
|---|:---:|:---:|:---:|
| Ver mapa visual del parqueadero en tiempo real | Sí | Sí | Solo ubicación de su carro |
| Registrar llegada de carro (placa, foto, dueño) | Sí | Sí | No |
| Inspeccionar fotos y datos del dueño | Todos | Todos | Solo sus vehículos |
| Calcular tarifa mixta Diurna / Nocturna y pagar | Sí | Sí | Pago en línea de su sesión |
| Emitir / imprimir recibo con código QR | Sí | Sí | Sí (propio) |
| Abrir / Cerrar Turno Diurno y Nocturno (arqueo) | Sí (todos) | Sí (su turno) | No |
| Configurar tarifas Diurna/Nocturna y zonas | Sí | No | No |
| Gestionar usuarios y reportes exportables CSV | Sí | No | No |

---

## 4. Consejos Clave de Arquitectura e Ingeniería para Producción

1. **Invariantes en Base de Datos (No solo en el frontend):**
   Usa **índices únicos parciales** (`WHERE status IN ('PARKED', 'PAID')`) en `parking_sessions(spot_id)` y `parking_sessions(vehicle_id)`. Así, aunque dos operadores en celulares distintos intenten asignar la misma celda `A-01` en el mismo milisegundo, la base de datos bloquea la colisión de forma atómica.
2. **Motor de Tarifas Puro e Idempotente (Cruce Diurno/Nocturno):**
   Nunca calcules dinero con números flotantes JS sin redondeo entero (centavos) o `NUMERIC(12,2)`. El motor de cálculo recorre los bloques de tiempo entre `entry_time` y `exit_time` separando exactamente los minutos de **Turno Diurno (06:00–18:00)** y **Turno Nocturno (18:00–06:00)**, aplicando periodo de gracia y tope nocturno automáticamente.
3. **Almacenamiento de Fotos de Vehículos:**
   En local se guardan en `/public/uploads/` y `/public/images/cars/`. En producción a gran escala, guarda las fotos en **Object Storage (S3 / Cloudflare R2 / Vercel Blob / Supabase Storage)** con URLs firmadas o CDN y comprime a WebP en el cliente móvil antes de subir para ahorrar datos celulares 4G/5G.
4. **Seguridad y Auditoría de Caja:**
   - Contraseñas con `scrypt` (sal aleatoria por usuario) y comparación `timingSafeEqual`.
   - Sesiones con cookies `HttpOnly`, `SameSite=Lax`, firmadas con HMAC-SHA256.
   - Nunca borres sesiones ni pagos (`DELETE`): usa estados (`COMPLETED`, `CANCELLED`, `REFUNDED`) y registra cada acción crítica en `audit_logs` para evitar fraudes en el arqueo de caja entre turno diurno y nocturno.
5. **Experiencia Mobile-First para Operadores en Patio:**
   El atributo `<input type="file" accept="image/*" capture="environment">` abre directamente la cámara trasera en celulares/tablets para fotografiar el carro al instante al momento de ingresar, sin instalar apps nativas.
6. **Evolución Futura (Roadmap Recomendado):**
   - **LPR / ANPR (Reconocimiento Automático de Placas):** Integrar cámara IP en la talanquera conectada vía Webhook a `/api/sessions` para auto-rellenar placa y foto.
   - **Pasarela de Pagos Real:** Conectar Stripe / MercadoPago / Wompi en `/api/sessions/[id]/pay` con verificación por Webhook.
   - **Notificaciones WhatsApp / SMS:** Enviar ticket digital y alerta de pago al teléfono del dueño registrado.
