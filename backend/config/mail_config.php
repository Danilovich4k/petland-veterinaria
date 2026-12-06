<?php
declare(strict_types=1);

/**
 * Pet Land — Configuración Centralizada de Servidor SMTP (Gmail)
 * Almacenamiento seguro del lado del servidor para envío de correos.
 * 
 * NUNCA exponer estas credenciales en HTML, JS, CSS, respuestas JSON ni logs.
 */

// Cargar variables de entorno desde el archivo .env en la raíz del proyecto si existe
$envFile = __DIR__ . '/../../.env';
if (file_exists($envFile)) {
    $lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    foreach ($lines as $line) {
        $lineClean = trim($line);
        if ($lineClean === '' || strpos($lineClean, '#') === 0) {
            continue;
        }
        if (strpos($lineClean, '=') !== false) {
            list($name, $value) = explode('=', $lineClean, 2);
            $name = trim($name);
            $value = trim($value, " \t\n\r\0\x0B\"'");
            if (!empty($name)) {
                if (getenv($name) === false) {
                    putenv("{$name}={$value}");
                }
                if (!isset($_ENV[$name])) {
                    $_ENV[$name] = $value;
                }
                if (!isset($_SERVER[$name])) {
                    $_SERVER[$name] = $value;
                }
            }
        }
    }
}

return [
    'smtp_host'       => getenv('SMTP_HOST') ?: 'smtp.gmail.com',
    'smtp_port'       => (int)(getenv('SMTP_PORT') ?: 587),
    'smtp_user'       => getenv('SMTP_USER') ?: getenv('SMTP_USERNAME') ?: '',
    'smtp_pass'       => getenv('SMTP_PASS') ?: getenv('SMTP_PASSWORD') ?: '',
    'smtp_secure'     => getenv('SMTP_SECURE') ?: 'tls', // TLS (STARTTLS en puerto 587)
    'smtp_from_email' => getenv('SMTP_FROM_EMAIL') ?: (getenv('SMTP_USER') ?: 'noreply@petland.cl'),
    'smtp_from_name'  => 'Clínica Veterinaria Pet Land'
];
