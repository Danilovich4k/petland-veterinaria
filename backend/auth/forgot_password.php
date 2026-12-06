<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint Backend de Solicitud de Recuperación de Contraseña
 * 
 * Recibe solicitudes POST con correo electrónico, aplica rate-limiting dual atómico (IP y correo),
 * genera tokens aleatorios seguros (SHA-256) con expiración a 30 minutos, almacena la solicitud
 * y gestiona el envío de correo sin revelar la existencia de cuentas (protección anti-enumeración).
 */

header('Content-Type: application/json; charset=utf-8');

// 1. Validar método HTTP (Solo POST permitido)
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => 'Método no permitido. Solo se aceptan peticiones POST.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../utils/mailer.php';
require_once __DIR__ . '/../utils/url_helper.php';
require_once __DIR__ . '/../utils/rate_limit_helper.php';

// 2. Leer datos recibidos (Soporta JSON crudo y FormData)
$rawInput = file_get_contents('php://input');
$inputData = json_decode((string)$rawInput, true);

if (!is_array($inputData)) {
    $inputData = $_POST;
}

$emailRaw = isset($inputData['email']) ? (string)$inputData['email'] : '';
$email    = trim($emailRaw);

// Mensaje de respuesta pública genérica (Protección absoluta contra enumeración de usuarios)
$genericSuccessResponse = [
    'success' => true,
    'message' => 'Si el correo se encuentra registrado en Pet Land, recibirás instrucciones para recuperar tu contraseña.'
];

// 3. Validar que el formato de email sea válido
if (empty($email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Por favor ingresa un correo electrónico válido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$emailLower = strtolower($email);

// 4. Rate Limiting Dual: Por IP y por Correo Normalizado
// Límites: Máximo 10 solicitudes por IP y máximo 5 por correo en una ventana de 15 minutos (900s)
$windowSeconds   = 900;
$maxAttemptsIp   = 10;
$maxAttemptsMail = 5;

// Obtener IP sin confiar en cabeceras manipulables por clientes (evitando spoofing)
$rawIp = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
$ipAddress = filter_var($rawIp, FILTER_VALIDATE_IP) ? $rawIp : '127.0.0.1';
if ($ipAddress === '::1') {
    $ipAddress = '127.0.0.1';
}

$ipKey   = 'recup_ip_' . $ipAddress;
$mailKey = 'recup_mail_' . $emailLower;

// Comprobación e incremento atómicos en sección crítica única (Fail-Closed en storage privado)
$ipAllowed   = verificarEIncrementarRateLimitAtomico($ipKey, $maxAttemptsIp, $windowSeconds);
$mailAllowed = verificarEIncrementarRateLimitAtomico($mailKey, $maxAttemptsMail, $windowSeconds);

if (!$ipAllowed || !$mailAllowed) {
    http_response_code(429);
    echo json_encode([
        'success' => false,
        'message' => 'Demasiadas solicitudes de recuperación. Por favor intenta más tarde.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $db = getDB();

    // 5. Verificar si el correo pertenece a un usuario activo en Pet Land
    $stmtUser = $db->prepare("
        SELECT id_usuario, nombre, apellido 
        FROM usuarios 
        WHERE LOWER(email) = :email 
          AND estado = 'activo' 
        LIMIT 1
    ");
    $stmtUser->execute([':email' => $emailLower]);
    $user = $stmtUser->fetch();

    if ($user) {
        // 6. Inhabilitar tokens anteriores todavía activos para este correo
        $stmtInvalidate = $db->prepare("
            UPDATE password_resets 
            SET usado = 1 
            WHERE LOWER(email) = :email 
              AND usado = 0
        ");
        $stmtInvalidate->execute([':email' => $emailLower]);

        // 7. Generar Token aleatorio seguro (32 bytes = 64 chars hex) y su hash SHA-256
        $tokenRaw  = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $tokenRaw);

        // 8. Insertar registro en la tabla `password_resets` con tipo 'recuperacion' y reloj de BD (30 minutos)
        $stmtInsert = $db->prepare("
            INSERT INTO password_resets (email, tipo, token_hash, expiracion, usado, fecha_creacion) 
            VALUES (:email, 'recuperacion', :token_hash, DATE_ADD(NOW(), INTERVAL 30 MINUTE), 0, NOW())
        ");
        $stmtInsert->execute([
            ':email'      => $emailLower,
            ':token_hash' => $tokenHash
        ]);

        // CORRECCIÓN 3 & 4: Construir la URL completa del enlace de recuperación con APP_URL
        try {
            $baseUrl  = obtenerAppUrl();
            $resetUrl = $baseUrl . '/restablecer-password.html?token=' . $tokenRaw;
        } catch (Throwable $eUrl) {
            error_log("[PetLand Recovery]: Error en URL canónica: " . $eUrl->getMessage());
            $stmtInvalFail = $db->prepare("UPDATE password_resets SET usado = 1 WHERE token_hash = :hash");
            $stmtInvalFail->execute([':hash' => $tokenHash]);
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'message' => 'Error de configuración en el servicio de recuperación.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // 9. Enviar el correo electrónico mediante SMTP Real (PHPMailer)
        $userName = trim(($user['nombre'] ?? '') . ' ' . ($user['apellido'] ?? ''));
        $mailSuccess = false;
        try {
            $mailSuccess = (bool)enviarCorreoRecuperacion($emailLower, $resetUrl, $userName);
        } catch (Throwable $eMail) {
            error_log("[PetLand Mailer Error]: Error técnico al enviar correo a {$emailLower}: " . $eMail->getMessage());
        }

        // Si el envío falla, invalidar el token inmediatamente sin exponer errores al usuario
        if (!$mailSuccess) {
            $stmtInvalFail = $db->prepare("UPDATE password_resets SET usado = 1 WHERE token_hash = :hash");
            $stmtInvalFail->execute([':hash' => $tokenHash]);
            error_log("[PetLand Recovery Alert]: Envío de correo falló para {$emailLower}. Token invalidado por seguridad.");
        }
    }

    // 10. Retornar siempre la respuesta pública genérica anti-enumeración (HTTP 200 OK)
    http_response_code(200);
    echo json_encode($genericSuccessResponse, JSON_UNESCAPED_UNICODE);
    exit;

} catch (Throwable $e) {
    error_log("[PetLand Forgot Password Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno en el servidor. Por favor intenta más tarde.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
