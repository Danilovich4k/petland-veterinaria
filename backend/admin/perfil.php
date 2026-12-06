<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Perfil y Cambio de Contraseña
 * Permite al Administrador consultar sus datos y actualizar de forma segura su contraseña de acceso.
 * Exclusivo para Administrador (id_rol = 1) con verificación CSRF obligatoria en mutaciones.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../utils/password_helper.php';

// 1. Validar autenticación de sesión
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (!function_exists('safe_mb_strlen')) {
    function safe_mb_strlen(string $str): int {
        return function_exists('mb_strlen') ? mb_strlen($str, 'UTF-8') : strlen($str);
    }
}

// 2. Validar rol exclusivo Administrador (id_rol = 1)
if (obtenerIdRol() !== 1) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado. Se requieren privilegios de Administrador.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$currentAdminId = (int)($_SESSION['usuario_id'] ?? 0);

if ($currentAdminId <= 0) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'Sesión inválida o identificador de usuario no encontrado.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 3. Exigir verificación de CSRF en operaciones de escritura
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
    verificarCSRFToken();
}

try {
    $db = getDB();

    switch ($method) {
        // ── GET: Consultar Datos del Perfil del Administrador ────────────────
        case 'GET':
            $stmt = $db->prepare("
                SELECT id_usuario, id_rol, nombre, apellido, rut, email, telefono, estado, fecha_registro
                FROM usuarios
                WHERE id_usuario = :id AND id_rol = 1
                LIMIT 1
            ");
            $stmt->execute([':id' => $currentAdminId]);
            $adminUser = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$adminUser) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Registro de administrador no encontrado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'message' => 'Perfil obtenido correctamente.',
                'data'    => $adminUser
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── POST / PUT: Cambio de Contraseña Administrativa ──────────────────
        case 'POST':
        case 'PUT':
            $rawInput = file_get_contents('php://input');
            $data = [];
            if (!empty($rawInput)) {
                $jsonData = json_decode($rawInput, true);
                if (is_array($jsonData)) {
                    $data = $jsonData;
                }
            }
            if (empty($data)) {
                $data = $_POST;
            }

            $passActual    = (string)($data['password_actual'] ?? '');
            $passNueva     = (string)($data['password_nueva'] ?? '');
            $passConfirmar = (string)($data['password_confirmar'] ?? $data['confirmar_password'] ?? '');

            if (empty($passActual) || empty($passNueva) || empty($passConfirmar)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Todos los campos de contraseña son obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($passActual === $passNueva) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La nueva contraseña no puede ser idéntica a la contraseña actual.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($passNueva !== $passConfirmar) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La nueva contraseña y su confirmación no coinciden.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $errPass = validarPoliticaPassword($passNueva);
            if ($errPass !== null) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => $errPass
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Verificar la contraseña actual contra el hash almacenado
            $stmtHash = $db->prepare("SELECT password_hash FROM usuarios WHERE id_usuario = :id LIMIT 1");
            $stmtHash->execute([':id' => $currentAdminId]);
            $currentHash = $stmtHash->fetchColumn();

            // Regla de Seguridad Fase 5.17.13.5.1: Cuentas históricas Bcrypt no migran desde perfil
            // para evitar perpetuar posibles ambigüedades por truncamiento a 72 bytes.
            if (!esHashArgon2id((string)$currentHash)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Por motivos de seguridad y actualización criptográfica a Argon2id, las cuentas con credenciales históricas deben utilizar el enlace oficial de restablecimiento por correo para actualizar su contraseña.',
                    'requiere_recuperacion' => true
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (!verificarPasswordSeguro($passActual, (string)$currentHash)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La contraseña actual ingresada es incorrecta.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Generar nuevo hash criptográfico seguro mediante Argon2id centralizado
            $nuevoHash = hashPasswordSeguro($passNueva);

            $stmtUpdate = $db->prepare("
                UPDATE usuarios 
                SET password_hash = :hash 
                WHERE id_usuario = :id
            ");
            $stmtUpdate->execute([
                ':hash' => $nuevoHash,
                ':id'   => $currentAdminId
            ]);

            // Regenerar ID de sesión por seguridad tras actualización de credenciales
            if (session_status() === PHP_SESSION_ACTIVE) {
                session_regenerate_id(true);
            }

            echo json_encode([
                'success' => true,
                'message' => 'Contraseña actualizada exitosamente.'
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método no permitido. Solo se aceptan GET, POST y PUT.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Perfil] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar la solicitud de perfil.'
    ], JSON_UNESCAPED_UNICODE);
}
