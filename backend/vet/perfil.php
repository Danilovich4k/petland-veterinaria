<?php
declare(strict_types=1);

/**
 * Pet Land — API Médica: Perfil del Profesional Veterinario
 * Base de Datos Oficial: petland_produccion
 * Consulta y actualización segura de información profesional del veterinario en sesión activa.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../auth/csrf.php';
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

// 2. Validar rol Veterinario (id_rol = 3)
$idRol = obtenerIdRol();
if ($idRol !== 3) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso restringido a profesionales médicos veterinarios.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── GET: Consultar Perfil del Veterinario Autenticado ─────────────────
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
                    u.estado AS estado_usuario,
                    u.ultimo_acceso,
                    u.fecha_registro,
                    p.id_profesional,
                    p.especialidad,
                    p.nro_colegiatura,
                    p.experiencia_anos,
                    p.universidad,
                    p.biografia,
                    p.foto_url,
                    p.estado AS estado_profesional
                FROM usuarios u
                LEFT JOIN profesionales p ON p.id_usuario = u.id_usuario
                WHERE u.id_usuario = :id
                LIMIT 1
            ");
            $stmt->execute([':id' => $idUsuario]);
            $prof = $stmt->fetch();

            if (!$prof) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Perfil profesional no encontrado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'data' => [
                    'id_usuario'            => (int)$prof['id_usuario'],
                    'id_profesional'        => $prof['id_profesional'] !== null ? (int)$prof['id_profesional'] : null,
                    'id_rol'                => (int)$prof['id_rol'],
                    'nombre'                => $prof['nombre'],
                    'apellido'              => $prof['apellido'],
                    'nombre_completo'       => $prof['nombre_completo'],
                    'rut'                   => $prof['rut'],
                    'email'                 => $prof['email'],
                    'telefono'              => $prof['telefono'],
                    'especialidad'          => $prof['especialidad'] ?? 'Medicina Veterinaria',
                    'nro_colegiatura'       => $prof['nro_colegiatura'] ?? '',
                    'matricula_profesional' => $prof['nro_colegiatura'] ?? '',
                    'experiencia_anos'      => $prof['experiencia_anos'] !== null ? (int)$prof['experiencia_anos'] : null,
                    'universidad'           => $prof['universidad'] ?? '',
                    'biografia'             => $prof['biografia'] ?? '',
                    'foto_url'              => $prof['foto_url'] ?? '',
                    'estado_usuario'        => $prof['estado_usuario'],
                    'estado_profesional'    => $prof['estado_profesional'] ?? 'activo'
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── POST / PUT: Actualizar Datos de Perfil ────────────────────────────
        case 'POST':
        case 'PUT':
            // Validación estricta anti-CSRF para operaciones mutadoras
            verificarCSRFToken();

            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $nombre   = trim((string)($data['nombre'] ?? ''));
            $apellido = trim((string)($data['apellido'] ?? ''));
            $telefono = trim((string)($data['telefono'] ?? ''));

            if (empty($nombre) || empty($apellido) || empty($telefono)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Nombre, apellido y teléfono son obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar longitud y caracteres seguros
            if (mb_strlen($nombre) > 100 || mb_strlen($apellido) > 100) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Nombre y apellido no pueden superar los 100 caracteres.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (mb_strlen($telefono) > 25) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El formato del teléfono es demasiado extenso.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $db->beginTransaction();

            // 1. Actualizar tabla usuarios
            $stmtUser = $db->prepare("
                UPDATE usuarios 
                SET nombre = :nombre,
                    apellido = :apellido,
                    telefono = :telefono
                WHERE id_usuario = :id
            ");
            $stmtUser->execute([
                ':nombre'   => $nombre,
                ':apellido' => $apellido,
                ':telefono' => $telefono,
                ':id'       => $idUsuario
            ]);

            // 2. Sincronizar en tabla profesionales si existe registro
            $stmtProf = $db->prepare("
                UPDATE profesionales 
                SET nombre = :nombre,
                    apellido = :apellido
                WHERE id_usuario = :id
            ");
            $stmtProf->execute([
                ':nombre'   => $nombre,
                ':apellido' => $apellido,
                ':id'       => $idUsuario
            ]);

            $db->commit();

            // 3. Actualizar variables de sesión activas
            $_SESSION['usuario_nombre']   = $nombre;
            $_SESSION['usuario_apellido'] = $apellido;

            echo json_encode([
                'success' => true,
                'message' => 'Perfil profesional actualizado exitosamente.',
                'data' => [
                    'nombre'          => $nombre,
                    'apellido'        => $apellido,
                    'telefono'        => $telefono,
                    'nombre_completo' => $nombre . ' ' . $apellido
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método no permitido.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (PDOException $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Error Vet Perfil PDO] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error interno al procesar el perfil médico.'
    ], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Error Vet Perfil General] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error inesperado en el servidor.'
    ], JSON_UNESCAPED_UNICODE);
}

