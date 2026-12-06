<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Perfil de Usuario Recepcionista
 * Endpoints: GET (Consultar perfil de sesión activa), POST/PUT (Actualizar perfil)
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
verificarCSRFToken();
require_once __DIR__ . '/../config/database.php';

// 1. Validar autenticación
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Validar rol Recepcionista (id_rol = 2) o Administrador (id_rol = 1)
$idRol = obtenerIdRol();
if ($idRol !== 2 && $idRol !== 1) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso restringido al personal de recepción.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── GET: Consultar Perfil ─────────────────────────────────────────────
        case 'GET':
            $stmt = $db->prepare("
                SELECT 
                    u.id_usuario,
                    u.id_rol,
                    u.nombre,
                    u.apellido,
                    CONCAT(u.nombre, ' ', u.apellido) AS nombre_completo,
                    u.rut,
                    u.email,
                    u.telefono,
                    u.estado,
                    u.ultimo_acceso,
                    u.fecha_registro,
                    r.nombre_rol
                FROM usuarios u
                INNER JOIN roles r ON u.id_rol = r.id_rol
                WHERE u.id_usuario = :id
                LIMIT 1
            ");
            $stmt->execute([':id' => $idUsuario]);
            $user = $stmt->fetch();

            if (!$user) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'Usuario no encontrado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'data' => [
                    'id_usuario'      => (int)$user['id_usuario'],
                    'id_rol'          => (int)$user['id_rol'],
                    'nombre'          => $user['nombre'],
                    'apellido'        => $user['apellido'],
                    'nombre_completo' => $user['nombre_completo'],
                    'rut'             => $user['rut'],
                    'email'           => $user['email'],
                    'telefono'        => $user['telefono'],
                    'cargo'           => 'Recepción y Atención al Cliente',
                    'rol'             => $user['nombre_rol'],
                    'estado'          => $user['estado']
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── POST / PUT: Actualizar Perfil ─────────────────────────────────────
        case 'POST':
        case 'PUT':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $nombre   = trim((string)($data['nombre'] ?? ''));
            $apellido = trim((string)($data['apellido'] ?? ''));
            $telefono = trim((string)($data['telefono'] ?? ''));
            $email    = trim((string)($data['email'] ?? $data['correo'] ?? ''));

            if (empty($nombre) || empty($apellido) || empty($email) || empty($telefono)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Nombre, apellido, correo y teléfono son obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Formato de correo electrónico inválido.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar unicidad de email
            $stmtEmail = $db->prepare("SELECT id_usuario FROM usuarios WHERE email = :email AND id_usuario != :id LIMIT 1");
            $stmtEmail->execute([':email' => $email, ':id' => $idUsuario]);
            if ($stmtEmail->fetchColumn()) {
                http_response_code(409);
                echo json_encode(['success' => false, 'message' => 'El correo electrónico ya está registrado por otro usuario.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $stmtUp = $db->prepare("
                UPDATE usuarios 
                SET nombre = :nombre, apellido = :apellido, email = :email, telefono = :telefono 
                WHERE id_usuario = :id
            ");
            $stmtUp->execute([
                ':nombre'   => $nombre,
                ':apellido' => $apellido,
                ':email'    => $email,
                ':telefono' => $telefono,
                ':id'       => $idUsuario
            ]);

            // Actualizar sesión activa
            $_SESSION['nombre']   = $nombre;
            $_SESSION['apellido'] = $apellido;
            $_SESSION['email']    = $email;

            echo json_encode([
                'success' => true,
                'message' => 'Perfil actualizado exitosamente en MySQL.',
                'data' => [
                    'id_usuario'      => $idUsuario,
                    'nombre'          => $nombre,
                    'apellido'        => $apellido,
                    'nombre_completo' => "$nombre $apellido",
                    'email'           => $email,
                    'telefono'        => $telefono
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método HTTP no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    error_log('[PetLand Recepción Error - Perfil] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
