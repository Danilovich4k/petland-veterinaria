<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint Backend de Restablecimiento y Activación de Contraseñas
 * 
 * Recibe el token RAW y la nueva contraseña mediante POST JSON,
 * valida la política oficial de contraseñas de Pet Land, ejecuta el consumo atómico
 * del token dentro de una transacción PDO con SELECT ... FOR UPDATE, actualiza atómicamente
 * el campo `password_hash` en la tabla `usuarios` y marca condicionalmente el token como usado.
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
require_once __DIR__ . '/../utils/password_helper.php';

// 2. Leer datos recibidos (Soporta JSON crudo y FormData)
$rawInput = file_get_contents('php://input');
$inputData = json_decode((string)$rawInput, true);

if (!is_array($inputData)) {
    $inputData = $_POST;
}

$tokenRaw    = isset($inputData['token']) ? trim((string)$inputData['token']) : '';
$newPassword = isset($inputData['new_password']) ? (string)$inputData['new_password'] : (isset($inputData['password']) ? (string)$inputData['password'] : '');

// 3. Validar presencia de token y nueva contraseña
if (empty($tokenRaw) || empty($newPassword)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El token de recuperación y la nueva contraseña son requeridos.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 4. Validar Política Oficial de Contraseñas de Pet Land
if (trim($newPassword) === '') {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'La contraseña no puede estar compuesta solo por espacios.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$passLength = function_exists('mb_strlen') ? mb_strlen($newPassword, 'UTF-8') : strlen($newPassword);
if ($passLength < 8 || $passLength > 128) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'La contraseña debe tener entre 8 y 128 caracteres.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (!preg_match('/[A-Z]/', $newPassword) ||
    !preg_match('/[a-z]/', $newPassword) ||
    !preg_match('/[0-9]/', $newPassword) ||
    !preg_match('/[^A-Za-z0-9]/', $newPassword)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'La contraseña debe incluir al menos una mayúscula, una minúscula, un número y un carácter especial.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 5. Calcular Hash SHA-256 del token RAW recibido
$tokenHash = hash('sha256', $tokenRaw);

try {
    $db = getDB();

    // CORRECCIÓN 2: Iniciar la transacción ANTES de consultar el token
    $db->beginTransaction();

    // Consultar el token mediante SELECT ... FOR UPDATE (bloqueo exclusivo de fila)
    $stmtReset = $db->prepare("
        SELECT id, email, tipo, token_hash, expiracion, usado, NOW() AS hora_bd
        FROM password_resets 
        WHERE token_hash = :token_hash 
        LIMIT 1 
        FOR UPDATE
    ");
    $stmtReset->execute([':token_hash' => $tokenHash]);
    $resetData = $stmtReset->fetch();

    // Comprobar que el token exista
    if (!$resetData) {
        $db->rollBack();
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'El enlace de recuperación es inválido, ha expirado o ya fue utilizado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Comprobar que usado = 0
    if ((int)$resetData['usado'] !== 0) {
        $db->rollBack();
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'El enlace de recuperación es inválido, ha expirado o ya fue utilizado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Comprobar expiración contra la hora actual de la base de datos (Rechazar si hora actual >= expiración)
    $fechaExpiracion = strtotime((string)$resetData['expiracion']);
    $horaBd          = strtotime((string)($resetData['hora_bd'] ?? date('Y-m-d H:i:s')));

    if ($fechaExpiracion <= $horaBd) {
        $db->rollBack();
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'El enlace de recuperación es inválido, ha expirado o ya fue utilizado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $emailUser = strtolower(trim((string)$resetData['email']));

    // Buscar el usuario correspondiente en `usuarios` bajo bloqueo transaccional
    $stmtUser = $db->prepare("
        SELECT id_usuario, estado, id_rol 
        FROM usuarios 
        WHERE LOWER(email) = :email 
        LIMIT 1 
        FOR UPDATE
    ");
    $stmtUser->execute([':email' => $emailUser]);
    $user = $stmtUser->fetch();

    if (!$user) {
        $db->rollBack();
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'No fue posible encontrar la cuenta de usuario asociada.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Comprobar estado de la cuenta: Si está bloqueada, ningún token puede reactivarla
    $estadoActual = (string)($user['estado'] ?? 'inactivo');
    if ($estadoActual === 'bloqueado') {
        $db->rollBack();
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'Tu cuenta se encuentra bloqueada por seguridad. Contacta al administrador.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // CORRECCIÓN 6: Diferenciación estricta de propósito de tokens (invitacion vs recuperacion)
    $tipoToken  = $resetData['tipo'] ?? null;
    $rolUsuario = (int)($user['id_rol'] ?? 0);

    if (empty($tipoToken) || !in_array($tipoToken, ['invitacion', 'recuperacion'], true)) {
        $db->rollBack();
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'message' => 'El token no posee un propósito válido autorizado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Regla 1: Token de invitación permite activar cuentas inactivas o actualizar cuentas activas del personal (Roles 2 y 3)
    if ($tipoToken === 'invitacion') {
        if (!in_array($estadoActual, ['inactivo', 'activo'], true)) {
            $db->rollBack();
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Este enlace de invitación ya no es válido para el estado actual de la cuenta.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
        if (!in_array($rolUsuario, [2, 3], true)) {
            $db->rollBack();
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Las invitaciones administrativas solo aplican para cuentas de Recepción y Veterinarios.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    // Reglas 2 y 3: Token de recuperación solo puede restablecer contraseñas de cuentas activas
    if ($tipoToken === 'recuperacion') {
        if ($estadoActual !== 'activo') {
            $db->rollBack();
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'El enlace de recuperación solo puede utilizarse en cuentas activas.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }

    $idUsuario = (int)$user['id_usuario'];

    // Generar el nuevo hash seguro Argon2id centralizado (Fase 5.17.13.5.1)
    $newPasswordHash = hashPasswordSeguro($newPassword);

    // Tanto en invitación (cuenta inactiva o activa) como en recuperación (cuenta activa), el estado final es 'activo'
    $nuevoEstado = 'activo';

    $stmtUpdateUser = $db->prepare("
        UPDATE usuarios 
        SET password_hash = :password_hash,
            estado = :estado
        WHERE id_usuario = :id_usuario
    ");
    $stmtUpdateUser->execute([
        ':password_hash' => $newPasswordHash,
        ':estado'        => $nuevoEstado,
        ':id_usuario'    => $idUsuario
    ]);

    // Marcar el token como utilizado con una actualización condicional estricta:
    // WHERE id = :id AND usado = 0
    $stmtUpdateToken = $db->prepare("
        UPDATE password_resets 
        SET usado = 1 
        WHERE id = :id AND usado = 0
    ");
    $stmtUpdateToken->execute([':id' => (int)$resetData['id']]);

    // Comprobar que exactamente una fila haya sido modificada
    if ($stmtUpdateToken->rowCount() !== 1) {
        throw new RuntimeException("El token ya fue consumido por una solicitud simultánea.");
    }

    // Confirmar la transacción únicamente si todas las operaciones fueron exitosas
    $db->commit();

    // Respuesta de éxito: diferenciar activación de cuenta nueva frente a actualización de contraseña
    $esActivacion = ($tipoToken === 'invitacion' && $estadoActual === 'inactivo');
    $mensajeExito = $esActivacion
        ? 'Tu cuenta ha sido activada y tu contraseña establecida exitosamente. Ya puedes iniciar sesión.'
        : 'Tu contraseña ha sido actualizada exitosamente. Ya puedes iniciar sesión con tu nueva contraseña.';

    http_response_code(200);
    echo json_encode([
        'success'    => true,
        'message'    => $mensajeExito,
        'activacion' => $esActivacion
    ], JSON_UNESCAPED_UNICODE);
    exit;

} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log("[PetLand Reset Password Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno en el servidor al restablecer la contraseña. Por favor intenta más tarde.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
