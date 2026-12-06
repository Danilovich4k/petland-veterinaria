<?php
/**
 * Pet Land — Endpoint de Autenticación de Usuarios (Login)
 * Valida credenciales contra MySQL mediante PDO, inicia sesión segura y retorna redirección por rol.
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
require_once __DIR__ . '/session.php';
require_once __DIR__ . '/../utils/rate_limit_helper.php';
require_once __DIR__ . '/../utils/password_helper.php';

// 2. Obtener datos recibidos (Soporta JSON crudo y FormData)
$rawInput = file_get_contents('php://input');
$inputData = json_decode($rawInput, true);

if (!is_array($inputData)) {
    $inputData = $_POST;
}

$email    = isset($inputData['email']) ? trim((string)$inputData['email']) : '';
$password = isset($inputData['password']) ? (string)$inputData['password'] : '';

// 3. Validaciones básicas de entrada
if (empty($email) || empty($password)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Por favor ingresa tu correo electrónico y contraseña.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El formato del correo electrónico es inválido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 3.5. Configuración y Verificación de Rate Limiting Dual Atómico (ÁREA 2)
// Doble limitación: Máx. 25 intentos por IP y Máx. 5 intentos por (IP + cuenta normalizada) en 15 minutos
$windowSeconds    = 900; // 15 minutos
$maxAttemptsPair  = 5;   // Límite por combinación IP + Cuenta
$maxAttemptsIp    = 25;  // Límite global por IP

// Obtener dirección IP sin confiar en cabeceras manipulables por el cliente
$rawIp = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
$ipAddress = filter_var($rawIp, FILTER_VALIDATE_IP) ? $rawIp : '127.0.0.1';
if ($ipAddress === '::1') {
    $ipAddress = '127.0.0.1';
}

$normalizedEmail = strtolower(trim($email));

$ipKey   = 'login_ip_' . $ipAddress;
$pairKey = 'login_pair_' . $ipAddress . '|' . $normalizedEmail;

// Sección crítica atómica unificada bajo flock(LOCK_EX) en almacenamiento privado (Fail-Closed)
$currentPairCount = 0;
$currentIpCount   = 0;

$ipAllowed   = verificarEIncrementarRateLimitAtomico($ipKey, $maxAttemptsIp, $windowSeconds, $currentIpCount);
$pairAllowed = verificarEIncrementarRateLimitAtomico($pairKey, $maxAttemptsPair, $windowSeconds, $currentPairCount);

if (!$ipAllowed || !$pairAllowed) {
    header('Retry-After: ' . $windowSeconds);
    http_response_code(429);
    echo json_encode([
        'success'     => false,
        'message'     => 'Demasiados intentos de acceso fallidos. Por razones de seguridad, intenta nuevamente más tarde.',
        'retry_after' => $windowSeconds
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// Retardo progresivo a partir del tercer intento del par IP + cuenta (Soft Throttling)
if ($currentPairCount >= 3) {
    $delayMicro = min(1000000, ($currentPairCount - 2) * 350000);
    usleep($delayMicro);
}

try {
    // 4. Consulta preparada con JOIN a roles
    $sql = "SELECT 
                u.id_usuario,
                u.nombre,
                u.apellido,
                u.email,
                u.password_hash,
                u.estado,
                u.id_rol,
                r.nombre_rol
            FROM usuarios u
            INNER JOIN roles r ON r.id_rol = u.id_rol
            WHERE u.email = :email
            LIMIT 1";

    $stmt = $pdo->prepare($sql);
    $stmt->execute([':email' => $email]);
    $usuario = $stmt->fetch();

    // 5. Verificar credenciales mediante helper centralizado (Polimórfico: Bcrypt y Argon2id)
    $passwordValida = $usuario && verificarPasswordSeguro($password, (string)$usuario['password_hash']);
    $cuentaActiva   = $usuario && ($usuario['estado'] === 'activo');

    if (!$usuario || !$passwordValida || !$cuentaActiva) {
        http_response_code(401);
        echo json_encode([
            'success' => false,
            'message' => 'Correo o contraseña incorrectos.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Reiniciar el contador del par (IP + cuenta) al autenticar con éxito
    reiniciarRateLimitKey($pairKey);

    // Evitar que los inicios de sesión exitosos consuman permanentemente el límite de intentos fallidos globales por IP
    decrementarRateLimitKey($ipKey);

    // 6. Limpiar y regenerar ID de sesión para prevenir Session Fixation
    $_SESSION = [];
    session_regenerate_id(true);

    // 7. Establecer variables de sesión
    $_SESSION['usuario_id']    = (int)$usuario['id_usuario'];
    $_SESSION['nombre']        = (string)$usuario['nombre'];
    $_SESSION['apellido']      = (string)$usuario['apellido'];
    $_SESSION['email']         = (string)$usuario['email'];
    $_SESSION['id_rol']        = (int)$usuario['id_rol'];
    $_SESSION['rol']           = (string)$usuario['nombre_rol'];
    $_SESSION['last_activity'] = time();
    $_SESSION['csrf_token']    = bin2hex(random_bytes(32));

    // Si el usuario es de rol Cliente (id_rol = 4), resolver su id_cliente
    if ((int)$usuario['id_rol'] === 4) {
        $stmtCli = $pdo->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id LIMIT 1");
        $stmtCli->execute([':id' => $usuario['id_usuario']]);
        $idCli = $stmtCli->fetchColumn();
        if ($idCli) {
            $_SESSION['cliente_id'] = (int)$idCli;
        }
    }

    // 8. Actualizar marca de último acceso sin comprometer el login si falla
    try {
        $stmtUpdate = $pdo->prepare("UPDATE usuarios SET ultimo_acceso = NOW() WHERE id_usuario = :id");
        $stmtUpdate->execute([':id' => $usuario['id_usuario']]);
    } catch (Exception $eUpdate) {
        error_log("[PetLand Update Acceso Error]: " . $eUpdate->getMessage());
    }

    // 9. Determinar redirección según el rol oficial
    $redirectMap = [
        1 => 'panel-admin.html',
        2 => 'panel-recepcionista.html',
        3 => 'panel-veterinario.html',
        4 => 'panel-cliente.html'
    ];

    $redirectUrl = $redirectMap[(int)$usuario['id_rol']] ?? 'panel-cliente.html';

    // 10. Forzar guardado sincrónico de sesión antes de emitir respuesta
    session_write_close();

    // 11. Responder con éxito en formato JSON
    http_response_code(200);
    echo json_encode([
        'success'  => true,
        'message'  => 'Inicio de sesión exitoso.',
        'redirect' => $redirectUrl,
        'usuario'  => [
            'nombre'   => $usuario['nombre'] . ' ' . $usuario['apellido'],
            'email'    => $usuario['email'],
            'rol'      => $usuario['nombre_rol'],
            'id_rol'   => (int)$usuario['id_rol']
        ]
    ], JSON_UNESCAPED_UNICODE);
    exit;

} catch (PDOException $e) {
    error_log("[PetLand Login DB Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error en el servidor al procesar la solicitud. Por favor intenta nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
