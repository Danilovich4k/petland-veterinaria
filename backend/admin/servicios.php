<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Servicios
 * Base de Datos Oficial: pet_land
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

if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if (obtenerIdRol() !== 1) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado. Se requiere rol de Administrador.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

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

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── 1. GET: Consultar Servicios ─────────────────────────────────────
        case 'GET':
            $idServ = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_servicio']) ? (int)$_GET['id_servicio'] : null);
            $checkCitas = isset($_GET['check_citas']) && ((string)$_GET['check_citas'] === '1' || strtolower((string)$_GET['check_citas']) === 'true');

            if ($checkCitas) {
                if (!$idServ) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'ID de servicio no especificado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Validar existencia del servicio
                $stmtCheck = $db->prepare("SELECT id_servicio, nombre_servicio FROM servicios WHERE id_servicio = :id_servicio LIMIT 1");
                $stmtCheck->execute([':id_servicio' => $idServ]);
                $servExist = $stmtCheck->fetch();

                if (!$servExist) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Servicio no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Consultar conteo de citas futuras pendientes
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
                    'success' => true,
                    'id_servicio' => $idServ,
                    'total_citas' => $totalCitas
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "
                SELECT
                    id_servicio,
                    nombre_servicio,
                    nombre_servicio AS nombre,
                    descripcion,
                    precio,
                    duracion_minutos,
                    duracion_minutos AS duracion,
                    estado,
                    fecha_creacion
                FROM servicios
                WHERE 1=1
            ";

            if ($idServ) {
                $sql .= " AND id_servicio = :id_servicio";
                $stmt = $db->prepare($sql);
                $stmt->execute([':id_servicio' => $idServ]);
                $serv = $stmt->fetch();

                if (!$serv) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Servicio no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                echo json_encode(['success' => true, 'data' => $serv], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql .= " ORDER BY id_servicio ASC";
            $stmt = $db->query($sql);
            $servicios = $stmt->fetchAll();

            echo json_encode([
                'success' => true,
                'message' => 'Servicios obtenidos correctamente.',
                'data' => $servicios
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PUT / PATCH: Actualizar Servicio ─────────────────────────────
        case 'PUT':
        case 'PATCH':
            $idServ = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_servicio']) ? (int)$_GET['id_servicio'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true) ?? [];

            if (!$idServ && isset($data['id_servicio'])) {
                $idServ = (int)$data['id_servicio'];
            } elseif (!$idServ && isset($data['id'])) {
                $idServ = (int)$data['id'];
            }

            if (!$idServ) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de servicio no especificado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $fields = [];
            $params = [':id_servicio' => $idServ];

            if (isset($data['nombre_servicio']) || isset($data['nombre'])) {
                $nom = trim((string)($data['nombre_servicio'] ?? $data['nombre']));
                if (empty($nom)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El nombre del servicio no puede estar vacío.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                // H-04: Validación de longitud UTF-8
                if (mb_strlen($nom, 'UTF-8') > 120) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El nombre del servicio no puede exceder los 120 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                // H-03: Prevenir duplicado con otro servicio activo
                $stmtCheckDup = $db->prepare("
                    SELECT id_servicio 
                    FROM servicios 
                    WHERE LOWER(TRIM(nombre_servicio)) = LOWER(:nombre) 
                      AND estado = 'activo' 
                      AND id_servicio != :id_servicio 
                    LIMIT 1
                ");
                $stmtCheckDup->execute([':nombre' => $nom, ':id_servicio' => $idServ]);
                if ($stmtCheckDup->fetch()) {
                    http_response_code(409);
                    echo json_encode(['success' => false, 'message' => 'Ya existe otro servicio activo registrado con este nombre.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "nombre_servicio = :nombre_servicio";
                $params[':nombre_servicio'] = $nom;
            }
            if (isset($data['descripcion'])) {
                $descTrim = trim((string)$data['descripcion']);
                // H-04: Validación de longitud UTF-8
                if (mb_strlen($descTrim, 'UTF-8') > 2000) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La descripción no puede exceder los 2000 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "descripcion = :descripcion";
                $params[':descripcion'] = $descTrim;
            }
            if (isset($data['precio'])) {
                $precio = validarPrecio($data['precio']);
                if ($precio === null) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El precio debe ser un número mayor o igual a 0.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "precio = :precio";
                $params[':precio'] = $precio;
            }
            if (isset($data['duracion_minutos']) || isset($data['duracion'])) {
                $rawDur = $data['duracion_minutos'] ?? $data['duracion'];
                $duracion = validarDuracion($rawDur);
                if ($duracion === null) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La duración debe ser un número entero mayor que 0.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "duracion_minutos = :duracion_minutos";
                $params[':duracion_minutos'] = $duracion;
            }
            if (isset($data['estado'])) {
                $estadoInput = trim((string)$data['estado']);
                if ($estadoInput === 'activo') {
                    // Si se activa o mantiene activo, verificar que no colisione con otro servicio activo
                    $stmtCurrent = $db->prepare("SELECT nombre_servicio FROM servicios WHERE id_servicio = :id");
                    $stmtCurrent->execute([':id' => $idServ]);
                    $currRow = $stmtCurrent->fetch();
                    $targetNom = $nom ?? ($currRow['nombre_servicio'] ?? '');
                    if (!empty($targetNom)) {
                        $stmtCheckAct = $db->prepare("
                            SELECT id_servicio 
                            FROM servicios 
                            WHERE LOWER(TRIM(nombre_servicio)) = LOWER(:nombre) 
                              AND estado = 'activo' 
                              AND id_servicio != :id_servicio 
                            LIMIT 1
                        ");
                        $stmtCheckAct->execute([':nombre' => $targetNom, ':id_servicio' => $idServ]);
                        if ($stmtCheckAct->fetch()) {
                            http_response_code(409);
                            echo json_encode(['success' => false, 'message' => 'Ya existe otro servicio activo registrado con este nombre.'], JSON_UNESCAPED_UNICODE);
                            exit;
                        }
                    }
                }
                $fields[] = "estado = :estado";
                $params[':estado'] = $estadoInput;
            } elseif (isset($data['activo'])) {
                $estadoActivo = ((int)$data['activo'] === 1) ? 'activo' : 'inactivo';
                if ($estadoActivo === 'activo') {
                    $stmtCurrent = $db->prepare("SELECT nombre_servicio FROM servicios WHERE id_servicio = :id");
                    $stmtCurrent->execute([':id' => $idServ]);
                    $currRow = $stmtCurrent->fetch();
                    $targetNom = $nom ?? ($currRow['nombre_servicio'] ?? '');
                    if (!empty($targetNom)) {
                        $stmtCheckAct = $db->prepare("
                            SELECT id_servicio 
                            FROM servicios 
                            WHERE LOWER(TRIM(nombre_servicio)) = LOWER(:nombre) 
                              AND estado = 'activo' 
                              AND id_servicio != :id_servicio 
                            LIMIT 1
                        ");
                        $stmtCheckAct->execute([':nombre' => $targetNom, ':id_servicio' => $idServ]);
                        if ($stmtCheckAct->fetch()) {
                            http_response_code(409);
                            echo json_encode(['success' => false, 'message' => 'Ya existe otro servicio activo registrado con este nombre.'], JSON_UNESCAPED_UNICODE);
                            exit;
                        }
                    }
                }
                $fields[] = "estado = :estado";
                $params[':estado'] = $estadoActivo;
            }

            if (empty($fields)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'No se enviaron campos para actualizar.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "UPDATE servicios SET " . implode(', ', $fields) . " WHERE id_servicio = :id_servicio";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);

            echo json_encode([
                'success' => true,
                'message' => 'Servicio actualizado correctamente.',
                'data' => [
                    'id_servicio' => $idServ,
                    'campos_actualizados' => count($fields)
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. POST: Crear Servicio ─────────────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $nombre = trim((string)($data['nombre_servicio'] ?? $data['nombre'] ?? ''));
            $descripcion = trim((string)($data['descripcion'] ?? ''));
            $rawPrecio = $data['precio'] ?? 0;
            $rawDuracion = $data['duracion_minutos'] ?? $data['duracion'] ?? 30;
            $estado = trim((string)($data['estado'] ?? 'activo'));
            if (empty($estado)) $estado = 'activo';

            if (empty($nombre)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre del servicio es obligatorio.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // H-04: Validación de longitud UTF-8
            if (mb_strlen($nombre, 'UTF-8') > 120) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre del servicio no puede exceder los 120 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // H-04: Validación de longitud UTF-8 para descripción
            if (!empty($descripcion) && mb_strlen($descripcion, 'UTF-8') > 2000) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La descripción no puede exceder los 2000 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // H-03: Prevenir servicios duplicados activos (insensible a mayúsculas y espacios extremos)
            $stmtCheckDup = $db->prepare("
                SELECT id_servicio 
                FROM servicios 
                WHERE LOWER(TRIM(nombre_servicio)) = LOWER(:nombre) 
                  AND estado = 'activo' 
                LIMIT 1
            ");
            $stmtCheckDup->execute([':nombre' => $nombre]);
            if ($stmtCheckDup->fetch()) {
                http_response_code(409);
                echo json_encode(['success' => false, 'message' => 'Ya existe un servicio activo registrado con este nombre.'], JSON_UNESCAPED_UNICODE);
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

            $stmtInsert = $db->prepare("
                INSERT INTO servicios (nombre_servicio, descripcion, precio, duracion_minutos, estado, fecha_creacion)
                VALUES (:nombre_servicio, :descripcion, :precio, :duracion_minutos, :estado, NOW())
            ");
            $stmtInsert->execute([
                ':nombre_servicio' => $nombre,
                ':descripcion'     => $descripcion,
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
                    'precio'           => $precio,
                    'duracion_minutos' => $duracion,
                    'estado'           => $estado
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Servicios] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Ocurrió un error interno del servidor.'], JSON_UNESCAPED_UNICODE);
}
