<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Mi Perfil
 * Consulta y actualización segura de datos personales del tutor en sesión.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../utils/password_helper.php';
verificarCSRFToken();

if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Sesión no iniciada.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Control de Acceso RBAC: Rol Cliente (id_rol = 4)
if (obtenerIdRol() !== 4) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado. Este recurso es exclusivo para clientes tutores.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$db = getDB();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    switch ($method) {
        case 'GET':
            $stmt = $db->prepare("
                SELECT 
                    u.id_usuario,
                    u.nombre,
                    u.apellido,
                    u.rut,
                    u.email,
                    u.telefono,
                    u.estado,
                    u.fecha_registro,
                    cl.id_cliente,
                    cl.direccion,
                    cl.comuna,
                    cl.notas
                FROM usuarios u
                LEFT JOIN clientes cl ON u.id_usuario = cl.id_usuario
                WHERE u.id_usuario = :id_usuario
                LIMIT 1
            ");
            $stmt->execute([':id_usuario' => $idUsuario]);
            $perfil = $stmt->fetch();

            if (!$perfil) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'Perfil no encontrado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'data'    => $perfil
            ], JSON_UNESCAPED_UNICODE);
            break;

        case 'POST':
        case 'PUT':
        case 'PATCH':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $action = $data['action'] ?? 'update_profile';

            // A. Cambio seguro de contraseña (FASE 5.17.13.1 - Política Oficial Pet Land)
            if ($action === 'change_password') {
                $passActual    = (string)($data['password_actual'] ?? '');
                $passNueva     = (string)($data['password_nueva'] ?? '');
                $passConfirmar = (string)($data['password_confirmar'] ?? '');

                if (empty($passActual) || empty($passNueva) || empty($passConfirmar)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Todos los campos de contraseña son obligatorios.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if ($passActual === $passNueva) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La nueva contraseña no puede ser idéntica a la contraseña actual.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if ($passNueva !== $passConfirmar) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La nueva contraseña y su confirmación no coinciden.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $errPass = validarPoliticaPassword($passNueva);
                if ($errPass !== null) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => $errPass], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $stmtP = $db->prepare("SELECT password_hash FROM usuarios WHERE id_usuario = :id_usuario LIMIT 1");
                $stmtP->execute([':id_usuario' => $idUsuario]);
                $hashActual = $stmtP->fetchColumn();

                // Regla de Seguridad Fase 5.17.13.5.1: Cuentas históricas Bcrypt no migran desde perfil
                // para evitar perpetuar posibles ambigüedades por truncamiento a 72 bytes.
                if (!esHashArgon2id((string)$hashActual)) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Por motivos de seguridad y actualización criptográfica a Argon2id, las cuentas con credenciales históricas deben utilizar el enlace oficial de restablecimiento por correo para actualizar su contraseña.',
                        'requiere_recuperacion' => true
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if (!verificarPasswordSeguro($passActual, (string)$hashActual)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La contraseña actual ingresada es incorrecta.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $nuevoHash = hashPasswordSeguro($passNueva);
                $stmtUpPass = $db->prepare("UPDATE usuarios SET password_hash = :hash WHERE id_usuario = :id_usuario");
                $stmtUpPass->execute([
                    ':hash'       => $nuevoHash,
                    ':id_usuario' => $idUsuario
                ]);

                // Regenerar identificador de sesión tras actualización de credenciales para prevenir Session Fixation
                if (session_status() === PHP_SESSION_ACTIVE) {
                    session_regenerate_id(true);
                }

                echo json_encode([
                    'success' => true,
                    'message' => '¡Contraseña actualizada correctamente!'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // B. Actualización de datos de perfil
            $nombre    = trim((string)($data['nombre'] ?? ''));
            $apellido  = trim((string)($data['apellido'] ?? ''));
            $telefono  = trim((string)($data['telefono'] ?? ''));
            $direccion = trim((string)($data['direccion'] ?? ''));
            $comuna    = trim((string)($data['comuna'] ?? ''));

            if (empty($nombre) || empty($apellido)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Nombre y apellido son campos obligatorios.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $db->beginTransaction();

            // 1. Actualizar tabla usuarios
            $stmtU = $db->prepare("
                UPDATE usuarios 
                SET nombre = :nombre, apellido = :apellido, telefono = :telefono
                WHERE id_usuario = :id_usuario
            ");
            $stmtU->execute([
                ':nombre'     => $nombre,
                ':apellido'   => $apellido,
                ':telefono'   => $telefono,
                ':id_usuario' => $idUsuario
            ]);

            // 2. Actualizar tabla clientes
            $stmtC = $db->prepare("
                UPDATE clientes 
                SET direccion = :direccion, comuna = :comuna
                WHERE id_usuario = :id_usuario
            ");
            $stmtC->execute([
                ':direccion'  => $direccion,
                ':comuna'     => !empty($comuna) ? $comuna : null,
                ':id_usuario' => $idUsuario
            ]);

            $db->commit();

            // Actualizar variables en la sesión activa
            $_SESSION['nombre']   = $nombre;
            $_SESSION['apellido'] = $apellido;

            echo json_encode([
                'success' => true,
                'message' => '¡Cambios guardados correctamente!',
                'data'    => [
                    'nombre'    => $nombre,
                    'apellido'  => $apellido,
                    'telefono'  => $telefono,
                    'direccion' => $direccion,
                    'comuna'    => $comuna
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    error_log("[PetLand Perfil Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno al procesar el perfil. Por favor intenta nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
}
