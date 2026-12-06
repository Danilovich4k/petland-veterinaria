<?php
declare(strict_types=1);

/**
 * Pet Land — Plantilla de Configuración SMTP (Ejemplo)
 *
 * El archivo real `mail_config.php` lee estas credenciales desde `.env`.
 * Copia `.env.example` a `.env` y completa tus credenciales reales de correo.
 */

return [
    'smtp_host'       => 'smtp.ejemplo.com',
    'smtp_port'       => 587,
    'smtp_user'       => 'usuario@ejemplo.com',
    'smtp_pass'       => 'clave_aplicacion_ficticia',
    'smtp_secure'     => 'tls',
    'smtp_from_email' => 'no-responder@petland.local',
    'smtp_from_name'  => 'Clínica Veterinaria Pet Land'
];
