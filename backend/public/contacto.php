<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint Público de Recepción de Mensajes de Contacto (AUD-26)
 *
 * Recibe, valida y almacena consultas médicas e informativas enviadas
 * desde el formulario público de index.html en la base de datos MySQL (tabla: mensajes_contacto).
 *
 * Medidas de Seguridad Incorporadas:
 * 1. Generación de tokens/nonces temporales criptográficos mediante GET.
 * 2. Validación de Token/Nonce con firma HMAC-SHA256 (Anti-CSRF / Anti-Replay).
 * 3. Detección de Bots por Trampa Honeypot (campo señuelo invisible).
 * 4. Control de Velocidad Humana (Time-Lock: rechazo de envíos en < 3 segundos).
 * 5. Limitación de Tasa y Flood Control (Máximo 3 envíos por IP cada 10 minutos con cabecera Retry-After).
 * 6. Detección Heurística de Enlaces Excesivos y Patrones de Spam (BBCode / Links).
 * 7. Extracción de IP sin confiar en cabeceras manipulables por el cliente.
 * 8. Sanitización profunda de entradas y persistencia segura con sentencias preparadas PDO.
 */

// Cabeceras de seguridad y tipo de contenido JSON
header('Content-Type: application/json; charset=utf-8');
if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

// Polyfill de compatibilidad PHP para entornos donde la extensión mbstring no esté instalada
if (!function_exists('safe_mb_strlen')) {
    function safe_mb_strlen(?string $str): int {
        if ($str === null || $str === '') {
            return 0;
        }
        return function_exists('mb_strlen') ? mb_strlen($str, 'UTF-8') : strlen($str);
    }
}

// Cargar variables de entorno desde .env si existe para obtener la clave HMAC del formulario
(function (): void {
    $envFile = __DIR__ . '/../../.env';
    if (!file_exists($envFile) || !is_readable($envFile)) {
        return;
    }
    $lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return;
    }
    foreach ($lines as $line) {
        $lineClean = trim($line);
        if ($lineClean === '' || strpos($lineClean, '#') === 0 || strpos($lineClean, '=') === false) {
            continue;
        }
        list($name, $value) = explode('=', $lineClean, 2);
        $name = trim($name);
        $value = trim($value, " \t\n\r\0\x0B\"'");
        if ($name !== '') {
            if (getenv($name) === false) {
                putenv("{$name}={$value}");
            }
            if (!isset($_ENV[$name])) {
                $_ENV[$name] = $value;
            }
        }
    }
})();

$contactSecretKey = getenv('CONTACT_SECRET_KEY') ?: ($_ENV['CONTACT_SECRET_KEY'] ?? '');
$appEnvContact    = strtolower((string)(getenv('APP_ENV') ?: ($_ENV['APP_ENV'] ?? 'local')));

if ($contactSecretKey === '') {
    if ($appEnvContact === 'production') {
        http_response_code(500);
        echo json_encode([
            'success' => false,
            'message' => 'Configuración de seguridad del formulario no disponible.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    // Valor ficticio exclusivo para entorno local de desarrollo (configurar CONTACT_SECRET_KEY en .env)
    $contactSecretKey = 'dev-only-contact-hmac-key-configure-in-env';
}

// Capturar IP de origen segura (no confiar en cabeceras manipulables por el cliente)
$rawIp = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
$clientIp = filter_var($rawIp, FILTER_VALIDATE_IP) ? $rawIp : '127.0.0.1';
if ($clientIp === '::1') {
    $clientIp = '127.0.0.1';
}

// 1. Despacho de Token de Seguridad para el Formulario Público (Solicitudes GET)
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $now = time();
    $nonce = bin2hex(random_bytes(16));
    $sig = hash_hmac('sha256', $nonce . '|' . $now . '|' . $clientIp, $contactSecretKey);
    $token = $nonce . ':' . $now . ':' . $sig;

    http_response_code(200);
    echo json_encode([
        'success'   => true,
        'token'     => $token,
        'timestamp' => $now
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Validar Método HTTP (Solo POST permitido para envíos)
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => 'Método no permitido. Solo se aceptan peticiones GET o POST.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 3. Extraer datos de la petición (JSON y FormData / application/x-www-form-urlencoded)
$rawBody = file_get_contents('php://input');
$data = [];

if (!empty($rawBody)) {
    $jsonData = json_decode($rawBody, true);
    if (is_array($jsonData)) {
        $data = $jsonData;
    }
}

if (empty($data)) {
    $data = $_POST;
}

// 4. Extracción y Normalización de Entradas
$nombre   = isset($data['nombre'])   ? trim((string)$data['nombre'])   : '';
$email    = isset($data['email'])    ? trim((string)$data['email'])    : '';
$asunto   = isset($data['asunto'])   ? trim((string)$data['asunto'])   : '';
$mensaje  = isset($data['mensaje'])  ? trim((string)$data['mensaje'])  : '';

$honeypot = isset($data['website_url']) ? trim((string)$data['website_url']) : (isset($data['empresa_tutor']) ? trim((string)$data['empresa_tutor']) : '');
$token    = isset($data['form_token'])  ? trim((string)$data['form_token'])  : ($_SERVER['HTTP_X_CONTACT_TOKEN'] ?? '');

// 5. Verificación de Trampa Antibot (Honeypot)
if ($honeypot !== '') {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Solicitud rechazada por mecanismos de seguridad antibot.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 6. Verificación de Token Criptográfico (Nonce y Marca Temporal)
if ($token === '') {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Token de seguridad requerido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$tokenParts = explode(':', $token);
if (count($tokenParts) !== 3) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Token de seguridad con formato inválido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

[$tokenNonce, $tokenTimestampStr, $tokenSig] = $tokenParts;
$tokenTimestamp = (int)$tokenTimestampStr;

// Validar firma HMAC
$expectedSig = hash_hmac('sha256', $tokenNonce . '|' . $tokenTimestamp . '|' . $clientIp, $contactSecretKey);
if (!hash_equals($expectedSig, $tokenSig)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Token de seguridad inválido o manipulado.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$now = time();
$elapsed = $now - $tokenTimestamp;

// Time-lock: rechazo si el envío se realizó en menos de 3 segundos
if ($elapsed < 3) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El formulario se ha enviado demasiado rápido (inferior a 3 segundos).'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// Expiración de token tras 2 horas de inactividad
if ($elapsed > 7200) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El formulario ha expirado por inactividad. Por favor recarga la página e intenta nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// Verificación de token de un solo uso (Anti-Replay)
$tempDir = sys_get_temp_dir();
$usedNonceFile = $tempDir . DIRECTORY_SEPARATOR . 'petland_nonce_' . hash('sha256', $tokenNonce) . '.tmp';
if (file_exists($usedNonceFile)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Este token ya ha sido utilizado previamente. Por favor recarga la página.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 7. Limitación de Tasa y Flood Control (Máximo 3 envíos por IP cada 10 minutos)
$contactIpHash   = hash('sha256', 'petland_contact_ip_' . $clientIp);
$contactRateFile = $tempDir . DIRECTORY_SEPARATOR . 'petland_contact_rl_' . $contactIpHash . '.json';
$contactWindow   = 600; // 10 minutos
$maxContactLimit = 3;

$getContactRateLimit = function(string $file, int $windowSeconds): array {
    if (!file_exists($file)) {
        return ['count' => 0, 'first_attempt' => 0];
    }
    $fp = @fopen($file, 'rb');
    if (!$fp) {
        return ['count' => 0, 'first_attempt' => 0];
    }
    @flock($fp, LOCK_SH);
    $content = stream_get_contents($fp);
    @flock($fp, LOCK_UN);
    @fclose($fp);

    if (!$content) {
        return ['count' => 0, 'first_attempt' => 0];
    }
    $data = json_decode($content, true);
    if (!is_array($data) || !isset($data['count'], $data['first_attempt'])) {
        @unlink($file);
        return ['count' => 0, 'first_attempt' => 0];
    }
    $now = time();
    if (($now - (int)$data['first_attempt']) > $windowSeconds) {
        @unlink($file);
        return ['count' => 0, 'first_attempt' => 0];
    }
    return [
        'count'         => (int)$data['count'],
        'first_attempt' => (int)$data['first_attempt']
    ];
};

$recordContactRateLimit = function(string $file, int $windowSeconds): int {
    $fp = @fopen($file, 'c+b');
    if (!$fp) {
        return 1;
    }
    @flock($fp, LOCK_EX);
    $now = time();
    $content = stream_get_contents($fp);
    $data = ['count' => 1, 'first_attempt' => $now, 'last_attempt' => $now];

    if ($content) {
        $existing = json_decode($content, true);
        if (is_array($existing) && isset($existing['first_attempt']) && (($now - (int)$existing['first_attempt']) <= $windowSeconds)) {
            $data['count'] = ((int)($existing['count'] ?? 0)) + 1;
            $data['first_attempt'] = (int)$existing['first_attempt'];
            $data['last_attempt']  = $now;
        }
    }

    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($data));
    fflush($fp);
    @flock($fp, LOCK_UN);
    @fclose($fp);

    return (int)$data['count'];
};

$contactRateState = $getContactRateLimit($contactRateFile, $contactWindow);
if ($contactRateState['count'] >= $maxContactLimit) {
    $retryAfter = max(1, $contactWindow - ($now - $contactRateState['first_attempt']));
    header('Retry-After: ' . $retryAfter);
    http_response_code(429);
    echo json_encode([
        'success'     => false,
        'message'     => 'Has superado el límite de envíos permitido (máx. 3 cada 10 minutos). Por favor espera unos minutos o comunícate vía telefónica.',
        'retry_after' => $retryAfter
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 8. Filtros Heurísticos de Spam y Enlaces
$fullPayloadText = $nombre . ' ' . $asunto . ' ' . $mensaje;

// Rechazo si contiene más de 2 enlaces URL (http://, https://, www.)
$linkMatches = [];
$linkCount = preg_match_all('~(?:https?://|www\.)[^\s<]+~i', $fullPayloadText, $linkMatches);
if ($linkCount > 2) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El mensaje contiene demasiados enlaces (máximo 2 permitidos).'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// Rechazo si contiene patrones de etiquetas de spam (BBCode o HTML links)
if (preg_match('/\[url[=\]]|\[\/url\]|\[link[=\]]|<a\s+href=/i', $fullPayloadText)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El contenido contiene etiquetas o formato de spam no permitido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 9. Validaciones de Negocio en Backend
if ($nombre === '' || $email === '' || $asunto === '' || $mensaje === '') {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Todos los campos marcados con (*) son obligatorios.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (safe_mb_strlen($nombre) < 2 || safe_mb_strlen($nombre) > 120) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El nombre debe tener entre 2 y 120 caracteres.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (!filter_var($email, FILTER_VALIDATE_EMAIL) || safe_mb_strlen($email) > 150) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El formato del correo electrónico ingresado no es válido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (safe_mb_strlen($asunto) < 3 || safe_mb_strlen($asunto) > 150) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El asunto debe tener entre 3 y 150 caracteres.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (safe_mb_strlen($mensaje) < 5 || safe_mb_strlen($mensaje) > 3000) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El mensaje debe tener entre 5 y 3000 caracteres.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 10. Persistencia Segura en MySQL y Registro de Consumo
require_once __DIR__ . '/../config/database.php';

try {
    $db = getDB();

    // Insertar registro con consulta preparada
    $stmt = $db->prepare("
        INSERT INTO `mensajes_contacto` 
            (`nombre`, `email`, `asunto`, `mensaje`, `estado`, `ip_origen`, `fecha_envio`)
        VALUES 
            (:nombre, :email, :asunto, :mensaje, 'pendiente', :ip_origen, NOW())
    ");

    $stmt->execute([
        ':nombre'    => $nombre,
        ':email'     => $email,
        ':asunto'    => $asunto,
        ':mensaje'   => $mensaje,
        ':ip_origen' => $clientIp
    ]);

    // Marcar nonce como consumido de forma atómica
    @file_put_contents($usedNonceFile, (string)$now, LOCK_EX);

    // Contabilizar envío en control de tasa de la IP
    $recordContactRateLimit($contactRateFile, $contactWindow);

    http_response_code(200);
    echo json_encode([
        'success' => true,
        'message' => 'Tu mensaje ha sido recibido exitosamente. Nuestro equipo se pondrá en contacto contigo a la brevedad.'
    ], JSON_UNESCAPED_UNICODE);
    exit;

} catch (Throwable $e) {
    error_log("[PetLand Contacto Error]: " . $e->getMessage());

    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error al procesar tu solicitud. Por favor intenta más tarde o comunícate vía telefónica.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
