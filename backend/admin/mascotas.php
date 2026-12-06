<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Mascotas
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
require_once __DIR__ . '/pet_photo_helper.php';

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

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'POST' && isset($_POST['_method'])) {
    $method = strtoupper(trim((string)$_POST['_method']));
} elseif ($method === 'POST' && isset($_GET['_method'])) {
    $method = strtoupper(trim((string)$_GET['_method']));
}
$db = getDB();

try {
    switch ($method) {
        // ── 1. GET: Consultar Mascotas ──────────────────────────────────────
        case 'GET':
            $idMascota = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : null);
            $idCliente = isset($_GET['cliente_id']) ? (int)$_GET['cliente_id'] : (isset($_GET['id_cliente']) ? (int)$_GET['id_cliente'] : null);
            $search = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            $sql = "
                SELECT
                    m.id_mascota,
                    m.id_cliente,
                    m.nombre,
                    m.especie,
                    m.raza,
                    m.sexo,
                    m.fecha_nacimiento,
                    m.peso_kg,
                    m.color,
                    m.microchip,
                    m.alergias_notas,
                    m.foto_url,
                    m.estado,
                    m.fecha_creacion,
                    u.nombre AS tutor_nombre,
                    u.apellido AS tutor_apellido,
                    u.rut AS tutor_rut,
                    u.email AS tutor_email,
                    u.telefono AS tutor_telefono
                FROM mascotas m
                INNER JOIN clientes c ON m.id_cliente = c.id_cliente
                INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
                WHERE 1=1
            ";

            $params = [];
            if ($idMascota) {
                $sql .= " AND m.id_mascota = :id_mascota";
                $params[':id_mascota'] = $idMascota;
            }
            if ($idCliente) {
                $sql .= " AND m.id_cliente = :id_cliente";
                $params[':id_cliente'] = $idCliente;
            }
            if ($search !== '') {
                $sql .= " AND (m.nombre LIKE :s_nombre OR m.raza LIKE :s_raza OR m.microchip LIKE :s_chip OR u.nombre LIKE :s_cnom OR u.apellido LIKE :s_cape OR u.rut LIKE :s_rut)";
                $searchWildcard = "%{$search}%";
                $params[':s_nombre'] = $searchWildcard;
                $params[':s_raza']   = $searchWildcard;
                $params[':s_chip']   = $searchWildcard;
                $params[':s_cnom']   = $searchWildcard;
                $params[':s_cape']   = $searchWildcard;
                $params[':s_rut']    = $searchWildcard;
            }

            $sql .= " ORDER BY m.id_mascota ASC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $mascotas = $stmt->fetchAll(PDO::FETCH_ASSOC);

            // Formatear campos numéricos y nombres compuestos para la UI
            $formatted = array_map(function ($m) {
                $m['id_mascota'] = (int)$m['id_mascota'];
                $m['id_cliente'] = (int)$m['id_cliente'];
                $m['peso_kg'] = $m['peso_kg'] !== null ? (float)$m['peso_kg'] : null;
                $m['tutor'] = trim(($m['tutor_nombre'] ?? '') . ' ' . ($m['tutor_apellido'] ?? ''));
                if (empty($m['tutor'])) {
                    $m['tutor'] = $m['tutor_email'] ?? 'Sin tutor';
                }
                // Si foto_url está vacía, resolver según especie/raza
                if (empty($m['foto_url'])) {
                    $m['foto_url'] = resolveDefaultPetPhoto((string)$m['especie'], (string)$m['raza']);
                }
                return $m;
            }, $mascotas);

            if ($idMascota && count($formatted) === 1) {
                echo json_encode([
                    'success' => true,
                    'data' => $formatted[0]
                ], JSON_UNESCAPED_UNICODE);
            } else {
                echo json_encode([
                    'success' => true,
                    'count' => count($formatted),
                    'data' => $formatted
                ], JSON_UNESCAPED_UNICODE);
            }
            break;

        // ── 2. PUT: Actualizar Mascota ──────────────────────────────────────
        case 'PUT':
            $idMascota = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }
            if (!$idMascota && isset($data['id_mascota'])) {
                $idMascota = (int)$data['id_mascota'];
            }
            if (!$idMascota && isset($data['id'])) {
                $idMascota = (int)$data['id'];
            }

            if (!$idMascota) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Falta el ID de la mascota a actualizar.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }
            // Validar que la edición de nombre/tutor no duplique otra mascota existente del tutor
            $newNombre = isset($data['nombre']) ? trim((string)$data['nombre']) : null;
            $newIdCliente = (isset($data['id_cliente']) || isset($data['cliente_id'])) ? (int)($data['id_cliente'] ?? $data['cliente_id']) : null;

            if ($newNombre !== null || $newIdCliente !== null) {
                $stCur = $db->prepare("SELECT id_cliente, nombre FROM mascotas WHERE id_mascota = ?");
                $stCur->execute([$idMascota]);
                $curRow = $stCur->fetch(PDO::FETCH_ASSOC);
                if ($curRow) {
                    $targetCliente = $newIdCliente !== null ? $newIdCliente : (int)$curRow['id_cliente'];
                    $targetNombre  = $newNombre !== null ? $newNombre : $curRow['nombre'];

                    $stmtDupCheck = $db->prepare("
                        SELECT id_mascota FROM mascotas 
                        WHERE id_cliente = :id_cliente 
                          AND LOWER(TRIM(nombre)) = LOWER(TRIM(:nombre))
                          AND id_mascota <> :id_mascota 
                          AND estado = 'activo'
                        LIMIT 1
                    ");
                    $stmtDupCheck->execute([
                        ':id_cliente' => $targetCliente,
                        ':nombre'     => $targetNombre,
                        ':id_mascota' => $idMascota
                    ]);
                    if ($stmtDupCheck->fetchColumn()) {
                        http_response_code(400);
                        echo json_encode([
                            'success' => false,
                            'message' => 'Ya tienes una mascota registrada con ese nombre.'
                        ], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                }
            }

            $fields = [];
            $params = [':id_mascota' => $idMascota];

            if (isset($data['nombre'])) {
                $fields[] = "nombre = :nombre";
                $params[':nombre'] = trim((string)$data['nombre']);
            }
            if (isset($data['id_cliente']) || isset($data['cliente_id'])) {
                $fields[] = "id_cliente = :id_cliente";
                $params[':id_cliente'] = (int)($data['id_cliente'] ?? $data['cliente_id']);
            }
            if (isset($data['especie'])) {
                $fields[] = "especie = :especie";
                $params[':especie'] = trim((string)$data['especie']);
            }
            if (isset($data['raza'])) {
                $fields[] = "raza = :raza";
                $params[':raza'] = trim((string)$data['raza']);
            }
            if (isset($data['sexo'])) {
                $fields[] = "sexo = :sexo";
                $params[':sexo'] = trim((string)$data['sexo']);
            }
            if (array_key_exists('fecha_nacimiento', $data)) {
                $fnVal = trim((string)($data['fecha_nacimiento'] ?? ''));
                $fields[] = "fecha_nacimiento = :fecha_nacimiento";
                $params[':fecha_nacimiento'] = !empty($fnVal) ? $fnVal : null;
            }
            if (isset($data['peso_kg']) || isset($data['peso'])) {
                $pesoVal = $data['peso_kg'] ?? $data['peso'];
                $fields[] = "peso_kg = :peso_kg";
                if ($pesoVal !== null && $pesoVal !== '') {
                    $pesoStr = str_replace(',', '.', trim((string)$pesoVal));
                    $params[':peso_kg'] = is_numeric($pesoStr) ? (float)$pesoStr : null;
                } else {
                    $params[':peso_kg'] = null;
                }
            }
            if (isset($data['color'])) {
                $fields[] = "color = :color";
                $params[':color'] = trim((string)$data['color']);
            }
            if (array_key_exists('microchip', $data)) {
                $microVal = trim((string)($data['microchip'] ?? ''));
                $targetMicro = (!empty($microVal) && $microVal !== '0') ? $microVal : null;
                if ($targetMicro !== null) {
                    $stmtChipDup = $db->prepare("
                        SELECT id_mascota FROM mascotas 
                        WHERE microchip = :microchip 
                          AND id_mascota != :id_mascota 
                        LIMIT 1
                    ");
                    $stmtChipDup->execute([
                        ':microchip' => $targetMicro,
                        ':id_mascota' => $idMascota
                    ]);
                    if ($stmtChipDup->fetchColumn()) {
                        http_response_code(409);
                        echo json_encode([
                            'success' => false,
                            'message' => 'El número de microchip ya está registrado en otra mascota.'
                        ], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                }
                $fields[] = "microchip = :microchip";
                $params[':microchip'] = $targetMicro;
            }
            if (isset($data['alergias_notas']) || isset($data['observaciones'])) {
                $obsVal = $data['alergias_notas'] ?? $data['observaciones'];
                $fields[] = "alergias_notas = :alergias_notas";
                $params[':alergias_notas'] = trim((string)$obsVal);
            }
            if (isset($_FILES['foto_archivo']) && $_FILES['foto_archivo']['error'] === UPLOAD_ERR_OK) {
                try {
                    $fUrl = saveUploadedPetPhoto($_FILES['foto_archivo']);
                    $fields[] = "foto_url = :foto_url";
                    $params[':foto_url'] = $fUrl;
                } catch (RuntimeException $e) {
                    error_log('[PetLand Admin Warning - Foto Mascota]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif (isset($_FILES['foto']) && $_FILES['foto']['error'] === UPLOAD_ERR_OK) {
                try {
                    $fUrl = saveUploadedPetPhoto($_FILES['foto']);
                    $fields[] = "foto_url = :foto_url";
                    $params[':foto_url'] = $fUrl;
                } catch (RuntimeException $e) {
                    error_log('[PetLand Admin Warning - Foto Mascota]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif (isset($data['foto_tipo']) && $data['foto_tipo'] === 'auto') {
                $esp = $data['especie'] ?? '';
                $raz = $data['raza'] ?? '';
                if (empty($esp) || empty($raz)) {
                    $stCheck = $db->prepare("SELECT especie, raza FROM mascotas WHERE id_mascota = ?");
                    $stCheck->execute([$idMascota]);
                    $petRow = $stCheck->fetch(PDO::FETCH_ASSOC);
                    if ($petRow) {
                        $esp = !empty($esp) ? $esp : $petRow['especie'];
                        $raz = !empty($raz) ? $raz : $petRow['raza'];
                    }
                }
                $fUrl = resolveDefaultPetPhoto((string)$esp, (string)$raz);
                $fields[] = "foto_url = :foto_url";
                $params[':foto_url'] = $fUrl;
            } elseif (isset($data['foto_url']) || isset($data['foto'])) {
                $fUrl = trim((string)($data['foto_url'] ?? $data['foto']));
                if ($fUrl !== '') {
                    $fields[] = "foto_url = :foto_url";
                    $params[':foto_url'] = $fUrl;
                }
            }
            if (isset($data['estado'])) {
                $fields[] = "estado = :estado";
                $params[':estado'] = trim((string)$data['estado']);
            }

            if (empty($fields)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'No se recibieron campos válidos para actualizar.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "UPDATE mascotas SET " . implode(', ', $fields) . " WHERE id_mascota = :id_mascota";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);

            echo json_encode([
                'success' => true,
                'message' => 'Mascota actualizada correctamente.',
                'data' => [
                    'id_mascota' => $idMascota,
                    'campos_actualizados' => count($fields)
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. POST: Crear Mascota ──────────────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idCliente       = isset($data['id_cliente']) ? (int)$data['id_cliente'] : (isset($data['cliente_id']) ? (int)$data['cliente_id'] : 0);
            $nombre          = isset($data['nombre']) ? trim((string)$data['nombre']) : '';
            $especie         = isset($data['especie']) ? trim((string)$data['especie']) : 'Canino';
            $raza            = isset($data['raza']) ? trim((string)$data['raza']) : '';
            $sexo            = isset($data['sexo']) ? trim((string)$data['sexo']) : 'Macho';
            $fechaNacimiento = !empty($data['fecha_nacimiento']) ? trim((string)$data['fecha_nacimiento']) : null;
            $pesoKg          = isset($data['peso_kg']) ? (float)$data['peso_kg'] : (isset($data['peso']) ? (float)$data['peso'] : null);
            $color           = isset($data['color']) ? trim((string)$data['color']) : null;
            $microchip       = !empty($data['microchip']) ? trim((string)$data['microchip']) : null;
            $alergiasNotas   = isset($data['alergias_notas']) ? trim((string)$data['alergias_notas']) : (isset($data['observaciones']) ? trim((string)$data['observaciones']) : null);
            $fotoUrl         = null;

            if (isset($_FILES['foto_archivo']) && $_FILES['foto_archivo']['error'] === UPLOAD_ERR_OK) {
                try {
                    $fotoUrl = saveUploadedPetPhoto($_FILES['foto_archivo']);
                } catch (RuntimeException $e) {
                    error_log('[PetLand Admin Warning - Foto Mascota]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif (isset($_FILES['foto']) && $_FILES['foto']['error'] === UPLOAD_ERR_OK) {
                try {
                    $fotoUrl = saveUploadedPetPhoto($_FILES['foto']);
                } catch (RuntimeException $e) {
                    error_log('[PetLand Admin Warning - Foto Mascota]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif (!empty($data['foto_url'])) {
                $fotoUrl = trim((string)$data['foto_url']);
            } elseif (!empty($data['foto'])) {
                $fotoUrl = trim((string)$data['foto']);
            }

            if (!$fotoUrl) {
                $fotoUrl = resolveDefaultPetPhoto($especie, $raza);
            }
            $estado          = isset($data['estado']) ? trim((string)$data['estado']) : 'activo';

            if (!$idCliente || empty($nombre) || empty($especie)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Faltan campos obligatorios (Tutor, Nombre o Especie).'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar duplicado de nombre por tutor
            $stmtDupCheck = $db->prepare("
                SELECT id_mascota FROM mascotas 
                WHERE id_cliente = :id_cliente 
                  AND LOWER(TRIM(nombre)) = LOWER(TRIM(:nombre))
                  AND estado = 'activo'
                LIMIT 1
            ");
            $stmtDupCheck->execute([
                ':id_cliente' => $idCliente,
                ':nombre'     => $nombre
            ]);
            if ($stmtDupCheck->fetchColumn()) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Ya tienes una mascota registrada con ese nombre.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar microchip duplicado si se ingresó
            if (!empty($microchip)) {
                $stmtChipCheck = $db->prepare("
                    SELECT id_mascota FROM mascotas 
                    WHERE microchip = :microchip 
                    LIMIT 1
                ");
                $stmtChipCheck->execute([':microchip' => $microchip]);
                if ($stmtChipCheck->fetchColumn()) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El número de microchip ya está registrado en otra mascota.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            $stmtInsert = $db->prepare("
                INSERT INTO mascotas (id_cliente, nombre, especie, raza, sexo, fecha_nacimiento, peso_kg, color, microchip, alergias_notas, foto_url, estado, fecha_creacion)
                VALUES (:id_cliente, :nombre, :especie, :raza, :sexo, :fecha_nacimiento, :peso_kg, :color, :microchip, :alergias_notas, :foto_url, :estado, NOW())
            ");

            $stmtInsert->execute([
                ':id_cliente'        => $idCliente,
                ':nombre'            => $nombre,
                ':especie'           => $especie,
                ':raza'              => $raza,
                ':sexo'              => $sexo,
                ':fecha_nacimiento'  => $fechaNacimiento,
                ':peso_kg'           => $pesoKg,
                ':color'             => $color,
                ':microchip'         => $microchip,
                ':alergias_notas'    => $alergiasNotas,
                ':foto_url'          => $fotoUrl,
                ':estado'            => $estado
            ]);

            $newId = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Mascota registrada exitosamente.',
                'data' => [
                    'id_mascota' => $newId
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Mascotas] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    if ($e instanceof PDOException && (int)($e->errorInfo[1] ?? 0) === 1062 && stripos($e->getMessage(), 'microchip') !== false) {
        http_response_code(409);
        echo json_encode([
            'success' => false,
            'message' => 'El número de microchip ya está registrado en otra mascota.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}

