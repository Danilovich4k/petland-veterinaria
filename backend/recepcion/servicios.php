<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Catálogo Oficial de Servicios Médicos
 * Base de Datos Oficial: pet_land (o pet_land_qa en pruebas)
 * 
 * Métodos soportados:
 * - GET: Catálogo de servicios activos, consulta por ID o conteo de citas futuras.
 * - POST: Creación de nuevos servicios con estado 'activo'.
 * - PUT: Edición de campos de un servicio (nombre, descripción, precio, duración).
 * - PATCH: Desactivación o conmutación lógica de estado ('activo' / 'inactivo').
 * 
 * Restricciones:
 * - Prohibición estricta de borrado físico (DELETE) para preservar historial clínico y contable.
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
        'message' => 'Acceso restringido al personal de recepción y administración.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$db = getDB();

/**
 * Valida si un precio es válido (numérico y >= 0)
 */
function validarPrecio($precio): ?float {
    if ($precio === null || $precio === '') {
        return null;
    }
    if (!is_numeric($precio)) {
        return null;
    }
    $val = (float)$precio;
    if ($val < 0) {
        return null;
    }
    return $val;
}

/**
 * Valida si una duración es un número entero estrictamente mayor que 0
 */
function validarDuracion($duracion): ?int {
    if ($duracion === null || $duracion === '') {
        return null;
    }
    if (!is_numeric($duracion)) {
        return null;
    }
    if (is_string($duracion) && strpos(trim($duracion), '.') !== false) {
        return null;
    }
    if (is_float($duracion) && floor($duracion) != $duracion) {
        return null;
    }
    $val = (int)$duracion;
    if ($val <= 0) {
        return null;
    }
    return $val;
}

try {
    switch ($method) {
        // ── 1. GET: Consultar Servicios / Detalle / Citas Futuras ───────────
        case 'GET':
            $idServ = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_servicio']) ? (int)$_GET['id_servicio'] : null);
            $checkCitas = isset($_GET['check_citas']) && ((string)$_GET['check_citas'] === '1' || strtolower((string)$_GET['check_citas']) === 'true');

            // 1.1 Verificación de citas futuras vigentes
            if ($checkCitas) {
                if (!$idServ || $idServ <= 0) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'ID de servicio no especificado o inválido.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $stmtCheck = $db->prepare("SELECT id_servicio, nombre_servicio, estado FROM servicios WHERE id_servicio = :id LIMIT 1");
                $stmtCheck->execute([':id' => $idServ]);
                $servExist = $stmtCheck->fetch();

                if (!$servExist) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Servicio no encontrado en el sistema.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $stmtCount = $db->prepare("
                    SELECT COUNT(*) AS total_citas
                    FROM citas
                    WHERE id_servicio = :id_servicio
                      AND (
                          fecha_cita > CURDATE()
                          OR (fecha_cita = CURDATE() AND hora_cita >= CURTIME())
                      )
                      AND estado IN ('Pendiente', 'Confirmada', 'Reprogramada', 'En atención')
                ");
                $stmtCount->execute([':id_servicio' => $idServ]);
                $totalCitas = (int)$stmtCount->fetchColumn();

                echo json_encode([
                    'success'     => true,
                    'id_servicio' => $idServ,
                    'nombre'      => $servExist['nombre_servicio'],
                    'estado'      => $servExist['estado'],
                    'total_citas' => $totalCitas
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 1.2 Detalle de un servicio específico
            if ($idServ && $idServ > 0) {
                $stmt = $db->prepare("
                    SELECT id_servicio, nombre_servicio, descripcion, precio, duracion_minutos, estado, fecha_creacion
                    FROM servicios
                    WHERE id_servicio = :id
                    LIMIT 1
                ");
                $stmt->execute([':id' => $idServ]);
                $servicio = $stmt->fetch();

                if (!$servicio) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Servicio no encontrado en el sistema.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                echo json_encode([
                    'success' => true,
                    'data'    => $servicio
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 1.3 Listado general de servicios con filtro opcional de estado y búsqueda
            $estadoParam = isset($_GET['estado']) ? strtolower(trim((string)$_GET['estado'])) : 'activo';
            $searchParam = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            $estadosPermitidos = ['activo', 'inactivo', 'all'];
            if (!in_array($estadoParam, $estadosPermitidos, true)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => "Valor de estado inválido. Valores permitidos: 'activo', 'inactivo', 'all'."
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "SELECT id_servicio, nombre_servicio, descripcion, precio, duracion_minutos, estado, fecha_creacion FROM servicios WHERE 1=1";
            $params = [];

            if ($estadoParam === 'activo') {
                $sql .= " AND estado = 'activo'";
            } elseif ($estadoParam === 'inactivo') {
                $sql .= " AND estado = 'inactivo'";
            }
            // Si es 'all', no se restringe por estado

            if ($searchParam !== '') {
                $sql .= " AND (nombre_servicio LIKE :search_nom OR COALESCE(descripcion, '') LIKE :search_desc)";
                $params[':search_nom']  = "%{$searchParam}%";
                $params[':search_desc'] = "%{$searchParam}%";
            }

            $sql .= " ORDER BY id_servicio ASC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $servicios = $stmt->fetchAll();

            echo json_encode([
                'success' => true,
                'total'   => count($servicios),
                'data'    => $servicios
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. POST: Crear Nuevo Servicio ───────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $nombre = trim((string)($data['nombre_servicio'] ?? $data['nombre'] ?? ''));
            $descripcion = trim((string)($data['descripcion'] ?? ''));
            $rawPrecio = $data['precio'] ?? null;
            $rawDuracion = $data['duracion_minutos'] ?? $data['duracion'] ?? 30;
            $estado = trim((string)($data['estado'] ?? 'activo'));
            if (empty($estado)) $estado = 'activo';

            if (empty($nombre)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre del servicio es obligatorio.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($nombre) > 120) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre del servicio no puede exceder los 120 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $precio = validarPrecio($rawPrecio);
            if ($precio === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El precio debe ser un número mayor o igual a 0.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $duracion = validarDuracion($rawDuracion);
            if ($duracion === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La duración debe ser un número entero mayor que 0.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($duracion > 480) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La duración no puede superar los 480 minutos.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $stmtInsert = $db->prepare("
                INSERT INTO servicios (nombre_servicio, descripcion, precio, duracion_minutos, estado, fecha_creacion)
                VALUES (:nombre_servicio, :descripcion, :precio, :duracion_minutos, :estado, NOW())
            ");
            $stmtInsert->execute([
                ':nombre_servicio' => $nombre,
                ':descripcion'     => $descripcion !== '' ? $descripcion : null,
                ':precio'          => $precio,
                ':duracion_minutos'=> $duracion,
                ':estado'          => $estado
            ]);

            $newId = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Servicio registrado exitosamente.',
                'data' => [
                    'id_servicio'      => $newId,
                    'nombre_servicio'  => $nombre,
                    'descripcion'      => $descripcion,
                    'precio'           => $precio,
                    'duracion_minutos' => $duracion,
                    'estado'           => $estado
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. PUT: Edición de Servicio Existente ────────────────────────────
        case 'PUT':
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idServ = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_servicio']) ? (int)$_GET['id_servicio'] : (isset($data['id_servicio']) ? (int)$data['id_servicio'] : (isset($data['id']) ? (int)$data['id'] : 0)));

            if ($idServ <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de servicio no especificado o inválido.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar existencia previa del servicio
            $stmtCheck = $db->prepare("SELECT id_servicio, estado FROM servicios WHERE id_servicio = :id LIMIT 1");
            $stmtCheck->execute([':id' => $idServ]);
            $servExist = $stmtCheck->fetch();

            if (!$servExist) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'Servicio no encontrado en el sistema.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $nombre = trim((string)($data['nombre_servicio'] ?? $data['nombre'] ?? ''));
            $descripcion = trim((string)($data['descripcion'] ?? ''));
            $rawPrecio = $data['precio'] ?? null;
            $rawDuracion = $data['duracion_minutos'] ?? $data['duracion'] ?? null;

            if (empty($nombre)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre del servicio no puede estar vacío.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($nombre) > 120) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre del servicio no puede exceder los 120 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $precio = validarPrecio($rawPrecio);
            if ($precio === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El precio debe ser un número mayor o igual a 0.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $duracion = validarDuracion($rawDuracion);
            if ($duracion === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La duración debe ser un número entero mayor que 0.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($duracion > 480) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La duración no puede superar los 480 minutos.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $stmtUpdate = $db->prepare("
                UPDATE servicios 
                SET nombre_servicio = :nombre,
                    descripcion = :descripcion,
                    precio = :precio,
                    duracion_minutos = :duracion
                WHERE id_servicio = :id
            ");
            $stmtUpdate->execute([
                ':nombre'      => $nombre,
                ':descripcion' => $descripcion !== '' ? $descripcion : null,
                ':precio'      => $precio,
                ':duracion'    => $duracion,
                ':id'          => $idServ
            ]);

            http_response_code(200);
            echo json_encode([
                'success' => true,
                'message' => 'Servicio actualizado exitosamente.',
                'data' => [
                    'id_servicio'      => $idServ,
                    'nombre_servicio'  => $nombre,
                    'descripcion'      => $descripcion,
                    'precio'           => $precio,
                    'duracion_minutos' => $duracion,
                    'estado'           => $servExist['estado']
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 4. PATCH: Desactivación / Conmutación Lógica de Estado ───────────
        case 'PATCH':
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idServ = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_servicio']) ? (int)$_GET['id_servicio'] : (isset($data['id_servicio']) ? (int)$data['id_servicio'] : (isset($data['id']) ? (int)$data['id'] : 0)));

            if ($idServ <= 0) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de servicio no especificado o inválido.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar existencia previa
            $stmtCheck = $db->prepare("SELECT id_servicio, nombre_servicio, estado FROM servicios WHERE id_servicio = :id LIMIT 1");
            $stmtCheck->execute([':id' => $idServ]);
            $servExist = $stmtCheck->fetch();

            if (!$servExist) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'Servicio no encontrado en el sistema.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Determinar nuevo estado
            $nuevoEstado = null;
            if (isset($data['estado'])) {
                $estadoParam = strtolower(trim((string)$data['estado']));
                if ($estadoParam === 'activo' || $estadoParam === 'inactivo') {
                    $nuevoEstado = $estadoParam;
                }
            } elseif (isset($data['activo'])) {
                $nuevoEstado = ((int)$data['activo'] === 1 || $data['activo'] === true || $data['activo'] === '1') ? 'activo' : 'inactivo';
            } elseif ((isset($_GET['action']) && $_GET['action'] === 'toggle') || (isset($data['action']) && $data['action'] === 'toggle')) {
                $nuevoEstado = ($servExist['estado'] === 'activo') ? 'inactivo' : 'activo';
            }

            if ($nuevoEstado === null) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => "Debe especificar un estado válido ('activo' o 'inactivo')."
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Si se desactiva, calcular conteo informativo de citas futuras
            $totalCitasFuturas = 0;
            if ($nuevoEstado === 'inactivo') {
                $stmtCount = $db->prepare("
                    SELECT COUNT(*) AS total_citas
                    FROM citas
                    WHERE id_servicio = :id_servicio
                      AND (
                          fecha_cita > CURDATE()
                          OR (fecha_cita = CURDATE() AND hora_cita >= CURTIME())
                      )
                      AND estado IN ('Pendiente', 'Confirmada', 'Reprogramada', 'En atención')
                ");
                $stmtCount->execute([':id_servicio' => $idServ]);
                $totalCitasFuturas = (int)$stmtCount->fetchColumn();
            }

            $stmtUpdate = $db->prepare("UPDATE servicios SET estado = :estado WHERE id_servicio = :id");
            $stmtUpdate->execute([
                ':estado' => $nuevoEstado,
                ':id'     => $idServ
            ]);

            http_response_code(200);
            echo json_encode([
                'success' => true,
                'message' => ($nuevoEstado === 'inactivo') 
                    ? "Servicio desactivado exitosamente. No estará disponible para nuevos agendamientos."
                    : "Servicio activado exitosamente.",
                'data' => [
                    'id_servicio'            => $idServ,
                    'nombre_servicio'        => $servExist['nombre_servicio'],
                    'estado'                 => $nuevoEstado,
                    'citas_futuras_vigentes' => $totalCitasFuturas
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 5. DELETE: Prohibido por Integridad Relacional e Histórica ────────
        case 'DELETE':
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'El borrado físico de servicios no está permitido para preservar el historial clínico y contable. Utilice la desactivación lógica (PATCH).'
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    error_log('[PetLand Recepción Error - Servicios] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error en el servidor al procesar la solicitud de servicios.'
    ], JSON_UNESCAPED_UNICODE);
}
