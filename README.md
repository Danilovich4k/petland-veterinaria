# 🐾 Pet Land — Sistema de Gestión Web para Clínica Veterinaria

**Proyecto académico de título desarrollado para la Clínica Veterinaria Pet Land (Puente Alto, Chile).**

![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![PHP](https://img.shields.io/badge/PHP-777BB4?style=for-the-badge&logo=php&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-4479A1?style=for-the-badge&logo=mysql&logoColor=white)
![PHPMailer](https://img.shields.io/badge/PHPMailer-SMTP%20TLS-0078D4?style=for-the-badge&logo=maildotru&logoColor=white)

[![Demo en Vivo](https://img.shields.io/badge/%F0%9F%8C%90_Acceder_a_la_Demo_en_Vivo-https%3A%2F%2Fpetland345--001--site1.htempurl.com%2F-2E7D32?style=for-the-badge)](https://petland345-001-site1.htempurl.com/)

🔗 **Enlace directo:** [https://petland345-001-site1.htempurl.com/](https://petland345-001-site1.htempurl.com/)

---

## 📋 1. Descripción del Proyecto

En muchas clínicas veterinarias, la coordinación diaria de citas, el registro clínico de pacientes, el seguimiento de vacunas o tratamientos, el control de inventario y la gestión de cobros suelen manejarse mediante planillas dispersas, agendas en papel o canales informales. Esta fragmentación genera errores de programación, pérdida de trazabilidad clínica y demoras en la atención a los tutores.

**Pet Land** nace con el objetivo de **centralizar y digitalizar íntegramente los procesos clínicos, operativos y administrativos** en una plataforma web unificada, segura y accesible según el perfil de cada usuario, mejorando la continuidad médica de las mascotas y la eficiencia operativa de la clínica.

---

## ✨ 2. Características Principales

### 🌐 Portal Público y Chatbot de Asistencia
- **Sitio institucional (`index.html`, `agendar.html`):** Presentación de la clínica, filosofía de atención, catálogo dinámico de servicios (`backend/public/servicios.php`), equipo médico (`backend/public/profesionales.php`), ubicación y formulario de contacto protegido contra bots y replay (`backend/public/contacto.php`).
- **Chatbot determinístico basado en reglas (`backend/chatbot/`):** Asistente virtual 100% local (`motor_reglas.php`, `conocimiento_base.php`, `consulta.php`, `js/chatbot.js`) sin dependencias de APIs externas de IA, con normalización léxica, *scoring* ponderado de intenciones, manejo de contexto y consulta de citas o información institucional en tiempo real.

### 👥 Perfiles de Usuario y Módulos

#### 🐶 Cliente (Tutor) — `panel-cliente.php` / `backend/cliente/`
- Gestión de perfil del tutor y registro/administración de sus mascotas (`perfil.php`, `mascotas.php`).
- Agendamiento de citas con validación de disponibilidad médica en tiempo real (`citas.php`, `disponibilidad.php`, `agendar.html`).
- Consulta de fichas clínicas, historial de atenciones y descarga controlada de documentos adjuntos de mascotas (`ficha.php`, `historial.php`, `documentos_mascota.php`).

#### 🗂️ Recepcionista — `panel-recepcionista.php` / `backend/recepcion/`
- Administración de la agenda diaria, confirmación, reprogramación y cancelación de citas (`citas.php`).
- Registro y actualización de clientes y mascotas, con control de disponibilidad horaria de profesionales (`clientes.php`, `mascotas.php`, `disponibilidad.php`, `servicios.php`).
- Gestión de pagos, recordatorios de atención, control de inventario y generación de reportes operativos (`pagos.php`, `recordatorios.php`, `inventario.php`, `reportes.php`).

#### 🩺 Veterinario — `panel-veterinario.php` / `backend/vet/`
- Consulta de agenda clínica diaria y cartera de pacientes asignados (`citas.php`, `pacientes.php`).
- Registro y seguimiento de fichas clínicas médicas (`fichas.php`).
- Administración de vacunas, tratamientos y emisión de recetas médicas (`vacunas.php`, `tratamientos.php`, `recetas.php`, `perfil.php`).

#### ⚙️ Administrador — `panel-admin.php` / `backend/admin/`
- Panel de control ejecutivo con indicadores globales de la clínica (`dashboard.php`).
- Gestión integral de usuarios, roles, profesionales, servicios y horarios de atención (`usuarios.php`, `profesionales.php`, `servicios.php`, `horarios.php`).
- Administración de productos, solicitudes de reposición de stock, moderación de opiniones, mensajes de contacto y configuración institucional (`productos.php`, `solicitudes_reposicion.php`, `opiniones.php`, `mensajes.php`, `configuracion.php`).

---

## 🏗️ 3. Arquitectura y Stack Tecnológico

La aplicación implementa una **arquitectura de tres capas** desacoplada y modular:

1. **Capa de Presentación (Frontend):** Vistas HTML5 y hojas de estilo CSS3 (`css/`) junto a módulos JavaScript (`js/`) que consumen los endpoints del sistema de forma asíncrona mediante Fetch API, además de guardias de acceso en servidor (`panel-*.php`) que validan sesión y rol antes de despachar cada panel.
2. **Capa de Lógica de Negocio y API (Backend PHP):** Endpoints RESTful en PHP agrupados por rol y dominio (`backend/admin/`, `backend/recepcion/`, `backend/vet/`, `backend/cliente/`, `backend/auth/`, `backend/public/`, `backend/chatbot/`), apoyados por utilidades transversales en `backend/utils/`.
3. **Capa de Datos (Persistencia MySQL con PDO):** Acceso centralizado mediante PDO (`backend/config/database.php`) con consultas preparadas, manejo transaccional y aislamiento estricto entre entorno local y producción.

| Capa / Función | Tecnología / Herramienta | Descripción en el Proyecto |
| :--- | :--- | :--- |
| **Estructura Web** | HTML5 | Vistas públicas, autenticación y paneles administrativos |
| **Estilos y Diseño** | CSS3 | Diseño responsivo por módulo y selector de fechas personalizado |
| **Interactividad** | JavaScript (ES6+) | Consumo Fetch API, validaciones de formularios, modales y chatbot |
| **Backend / API** | PHP | Endpoints JSON, lógica clínica/operativa y herramientas CLI |
| **Base de Datos** | MySQL (PDO) | Persistencia relacional con sentencias preparadas y transacciones |
| **Mensajería SMTP** | PHPMailer | Envío de correos STARTTLS para recuperación de contraseñas |
| **Servidor Web** | Apache / IIS | Reglas de reescritura, CSP y protección vía `.htaccess` y `web.config` |

---

## 🔐 4. Seguridad y Control

- **Control de acceso basado en roles (RBAC) y sesiones seguras (`backend/auth/session.php`):** Validación de sesión activa y rol estricto (`Administrador`, `Recepcionista`, `Veterinario`, `Cliente`) en cada vista protegida y endpoint, cookies `HttpOnly` / `SameSite=Lax`, expiración automática por inactividad (30 minutos) y regeneración de ID de sesión al autenticar.
- **Protección Anti-CSRF (`backend/auth/csrf.php`):** Generación y verificación mediante `hash_equals()` de tokens anti-CSRF por sesión en métodos mutadores (`POST`, `PUT`, `PATCH`, `DELETE`), y firma HMAC con *nonce* y *time-lock* en el formulario público de contacto (`backend/public/contacto.php`).
- **Rate Limiting atómico (`backend/utils/rate_limit_helper.php`):** Limitación de tasa con bloqueo exclusivo de archivos (`flock`) en almacenamiento privado (`storage/rate_limit/`) para login, registro, recuperación de contraseñas, contacto y chatbot.
- **Hashing seguro y recuperación vía correo (`backend/utils/password_helper.php`, `backend/utils/mailer.php`):** Política de contraseñas robustas (H-07), almacenamiento con **Argon2id** (y verificación polimórfica compatible con Bcrypt) y flujo de restablecimiento de contraseña mediante tokens temporales enviados por SMTP con **PHPMailer** (`forgot_password.php`, `reset_password.php`).
- **Auditoría criptográfica HMAC (`AuditHmacHelper.php`, `AuditCanonicalizer.php`, `AuditCheckpointManager.php`):** Encadenamiento de eventos sensibles de identidad (`auditoria_identidad`) con serialización canónica y firma HMAC-SHA-256, más herramienta CLI de verificación (`backend/cli/verificar_integridad_auditoria.php`).
- **Validación de identidad y perímetro:** Validación algorítmica de RUT chileno (`backend/utils/rut.php`), gestión de credenciales y claves mediante `.env` y bloqueo HTTP de directorios y archivos sensibles (`backend/config/`, `storage/`, `uploads/`, `.env`, `.sql`, `.log`) mediante `.htaccess` y `web.config`.

---

## 📊 5. Monitoreo y Análisis

- **Dashboards diferenciados por perfil:** Indicadores clave de operación diaria para Administrador (`backend/admin/dashboard.php`), Recepcionista (`backend/recepcion/dashboard.php`), Veterinario (`backend/vet/dashboard.php`) y Tutor (`backend/cliente/dashboard.php`).
- **Reportes de gestión:** Módulos dedicados para análisis administrativo (`backend/admin/reportes.php`, RF-11) y control operativo en recepción (`backend/recepcion/reportes.php`), con filtros por fecha y exportación CSV.
- **Control de inventario y reposición:** Monitoreo de stock con alertas y flujo de solicitudes entre Recepción (`backend/recepcion/inventario.php`) y Administración (`backend/admin/productos.php`, `backend/admin/solicitudes_reposicion.php`).
- **Verificación forense por consola:** Comprobación de integridad completa de la cadena de auditoría mediante:
  ```bash
  php backend/cli/verificar_integridad_auditoria.php
  ```

---

## 🔄 6. Metodología de Desarrollo

El desarrollo del proyecto se organizó bajo la metodología ágil **Scrum**, planificada en **6 Sprints de dos semanas** cada uno:
- **Gestión del Backlog:** Seguimiento de épicas, historias de usuario, tareas y entregables en **Azure DevOps**.
- **Asignación de Responsabilidades:** Definición clara de roles y puntos de aprobación mediante una **matriz RACI** a lo largo de las etapas de análisis, diseño, implementación, pruebas y despliegue.

---

## 💻 7. Instalación y Configuración Local

1. **Clonar el repositorio** dentro de la carpeta web de tu servidor local (por ejemplo en XAMPP: `C:\xampp\htdocs\petland`):
   ```bash
   git clone https://github.com/Danilovich4k/petland-veterinaria.git petland
   cd petland
   ```
2. **Crear el archivo de variables de entorno `.env`** copiando la plantilla `.env.example`:
   ```bash
   # Linux / macOS / Git Bash
   cp .env.example .env

   # Windows PowerShell
   Copy-Item .env.example .env
   ```
   *(También dispones de las plantillas `backend/config/database.example.php` y `backend/config/mail_config.example.php` como referencia de estructura).*
3. **Configurar las variables en `.env`:**
   - Define `APP_ENV=local` y `APP_URL=http://localhost/petland`.
   - Configura la conexión a MySQL (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`).
   - Configura las credenciales SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`) para habilitar el envío de correos con PHPMailer.
   - Establece tus propias claves locales para `PETLAND_AUDIT_HMAC_KEY` y `CONTACT_SECRET_KEY`.
4. **Preparar la base de datos MySQL:**
   - Inicia **Apache** y **MySQL** desde el Panel de Control de XAMPP.
   - Crea la base de datos definida en `.env` con cotejamiento `utf8mb4_unicode_ci` e importa el esquema de tablas del sistema.
5. **Acceder a la aplicación** desde tu navegador:
   ```text
   http://localhost/petland/
   ```
   ## 🎓 8. Autores

   - Proyecto desarrollado en el marco de la asignatura **Proyecto de Título** (2026):
     
  - **Bruno Martínez**
  - **Danilo Arias**
