<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Configuración Institucional
 * Permite persistir y consultar los parámetros globales de la clínica veterinaria.
 * Exclusivo para Administrador (id_rol = 1) con protección CSRF obligatoria en escritura.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../utils/rut.php';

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

// 3. Exigir verificación de CSRF en operaciones de escritura
if (in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
    verificarCSRFToken();
}

/**
 * Garantiza la existencia de la tabla configuracion_clinica y su fila inicial por defecto
 */
function asegurarTablaConfiguracion(PDO $db): void {
    $sql = "CREATE TABLE IF NOT EXISTS `configuracion_clinica` (
        `id` INT AUTO_INCREMENT PRIMARY KEY,
        `nombre` VARCHAR(255) NOT NULL DEFAULT 'Clínica Veterinaria Pet Land',
        `rut` VARCHAR(20) NOT NULL DEFAULT '76.890.123-6',
        `telefono` VARCHAR(50) NOT NULL DEFAULT '+56 9 8765 4321',
        `email` VARCHAR(150) NOT NULL DEFAULT 'contacto@petland.cl',
        `direccion` VARCHAR(255) NOT NULL DEFAULT 'Av. Concha y Toro 2450, Puente Alto, Santiago, Chile',
        `duracion` INT NOT NULL DEFAULT 30,
        `cancel_horas` INT NOT NULL DEFAULT 24,
        `actualizado_en` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
    $db->exec($sql);

    $stmtCount = $db->query("SELECT COUNT(*) FROM `configuracion_clinica`");
    if ((int)$stmtCount->fetchColumn() === 0) {
        $db->exec("INSERT INTO `configuracion_clinica` (`id`, `nombre`, `rut`, `telefono`, `email`, `direccion`, `duracion`, `cancel_horas`) 
                   VALUES (1, 'Clínica Veterinaria Pet Land', '76.890.123-6', '+56 9 8765 4321', 'contacto@petland.cl', 'Av. Concha y Toro 2450, Puente Alto, Santiago, Chile', 30, 24)");
    }
}

try {
    $db = getDB();
    asegurarTablaConfiguracion($db);

    switch ($method) {
        // ── GET: Obtener Configuración Institucional ─────────────────────────
        case 'GET':
            $stmt = $db->query("
                SELECT id, nombre, rut, telefono, email, direccion, duracion, cancel_horas, actualizado_en 
                FROM configuracion_clinica 
                ORDER BY id ASC 
                LIMIT 1
            ");
            $config = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$config) {
                $config = [
                    'id'           => 1,
                    'nombre'       => 'Clínica Veterinaria Pet Land',
                    'rut'          => '76.890.123-6',
                    'telefono'     => '+56 9 8765 4321',
                    'email'        => 'contacto@petland.cl',
                    'direccion'    => 'Av. Concha y Toro 2450, Puente Alto, Santiago, Chile',
                    'duracion'     => 30,
                    'cancel_horas' => 24
                ];
            } else {
                $config['duracion'] = (int)$config['duracion'];
                $config['cancel_horas'] = (int)$config['cancel_horas'];
            }

            echo json_encode([
                'success' => true,
                'message' => 'Configuración institucional obtenida correctamente.',
                'data'    => $config
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── POST / PUT: Actualizar Configuración Institucional ────────────────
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

            $nombre      = trim((string)($data['nombre'] ?? ''));
            $rut         = trim((string)($data['rut'] ?? ''));
            $telefono    = trim((string)($data['telefono'] ?? ''));
            $email       = trim((string)($data['email'] ?? ''));
            $direccion   = trim((string)($data['direccion'] ?? ''));
            $duracionRaw = $data['duracion'] ?? null;
            $cancelRaw   = $data['cancel_horas'] ?? ($data['cancelHoras'] ?? null);

            // Validaciones de integridad
            if (empty($nombre) || safe_mb_strlen($nombre) < 2 || safe_mb_strlen($nombre) > 255) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El nombre de la institución es obligatorio y debe tener entre 2 y 255 caracteres.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (empty($rut) || !validarRutChileno($rut)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El RUT de la clínica ingresado no es válido. Verifique el dígito verificador.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }
            $rutFormateado = formatearRutChileno($rut);

            if (empty($telefono) || safe_mb_strlen($telefono) < 6 || safe_mb_strlen($telefono) > 50) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El teléfono principal es obligatorio y debe tener un formato válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (empty($email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El correo electrónico de notificaciones no tiene un formato válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (empty($direccion) || safe_mb_strlen($direccion) < 3 || safe_mb_strlen($direccion) > 255) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La dirección de la casa matriz es obligatoria y debe tener entre 3 y 255 caracteres.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $duracion = is_numeric($duracionRaw) ? (int)$duracionRaw : 0;
            if ($duracion < 15 || $duracion > 120) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La duración de consulta estándar debe ser un número entero entre 15 y 120 minutos.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $cancelHoras = is_numeric($cancelRaw) ? (int)$cancelRaw : 0;
            if ($cancelHoras < 1 || $cancelHoras > 72) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La anticipación mínima para cancelar debe ser un número entero entre 1 y 72 horas.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Persistir en base de datos mediante sentencia preparada
            $stmtCheck = $db->query("SELECT id FROM configuracion_clinica ORDER BY id ASC LIMIT 1");
            $targetId = $stmtCheck->fetchColumn();

            if ($targetId) {
                $stmtUpdate = $db->prepare("
                    UPDATE configuracion_clinica 
                    SET nombre = :nombre,
                        rut = :rut,
                        telefono = :telefono,
                        email = :email,
                        direccion = :direccion,
                        duracion = :duracion,
                        cancel_horas = :cancel_horas
                    WHERE id = :id
                ");
                $stmtUpdate->execute([
                    ':nombre'       => $nombre,
                    ':rut'          => $rutFormateado,
                    ':telefono'     => $telefono,
                    ':email'        => $email,
                    ':direccion'    => $direccion,
                    ':duracion'     => $duracion,
                    ':cancel_horas' => $cancelHoras,
                    ':id'           => $targetId
                ]);
            } else {
                $stmtInsert = $db->prepare("
                    INSERT INTO configuracion_clinica (id, nombre, rut, telefono, email, direccion, duracion, cancel_horas)
                    VALUES (1, :nombre, :rut, :telefono, :email, :direccion, :duracion, :cancel_horas)
                ");
                $stmtInsert->execute([
                    ':nombre'       => $nombre,
                    ':rut'          => $rutFormateado,
                    ':telefono'     => $telefono,
                    ':email'        => $email,
                    ':direccion'    => $direccion,
                    ':duracion'     => $duracion,
                    ':cancel_horas' => $cancelHoras
                ]);
            }

            echo json_encode([
                'success' => true,
                'message' => 'Configuración institucional guardada exitosamente.',
                'data'    => [
                    'nombre'       => $nombre,
                    'rut'          => $rutFormateado,
                    'telefono'     => $telefono,
                    'email'        => $email,
                    'direccion'    => $direccion,
                    'duracion'     => $duracion,
                    'cancel_horas' => $cancelHoras
                ]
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
    error_log('[PetLand Admin Error - Configuración] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar la configuración.'
    ], JSON_UNESCAPED_UNICODE);
}
