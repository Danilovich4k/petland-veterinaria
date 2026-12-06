<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Clientes
 * Base de Datos Oficial: pet_land
 */

header('Content-Type: application/json; charset=utf-8');

require_once __DIR__ . '/../auth/session.php';
verificarCSRFToken();
require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../utils/rut.php';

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
$db = getDB();

try {
    switch ($method) {
        case 'GET':
            $idCliente = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_cliente']) ? (int)$_GET['id_cliente'] : null);
            $search = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            $sql = "
                SELECT
                    cl.id_cliente,
                    cl.id_usuario,
                    cl.region,
                    cl.comuna,
                    cl.calle,
                    cl.numero,
                    cl.depto_block,
                    cl.direccion,
                    cl.notas,
                    cl.fecha_creacion,
                    u.fecha_registro,
                    COALESCE(cl.fecha_creacion, u.fecha_registro) AS fecha_registro,
                    u.nombre,
                    u.apellido,
                    CONCAT(u.nombre, ' ', u.apellido) AS nombre_completo,
                    u.rut,
                    u.email,
                    u.telefono,
                    u.estado,
                    COUNT(DISTINCT m.id_mascota) AS total_mascotas,
                    COUNT(DISTINCT c.id_cita) AS total_citas
                FROM clientes cl
                INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                LEFT JOIN mascotas m ON cl.id_cliente = m.id_cliente
                LEFT JOIN citas c ON cl.id_cliente = c.id_cliente
                WHERE 1=1
            ";

            $params = [];
            if ($idCliente) {
                $sql .= " AND cl.id_cliente = :id_cliente";
                $params[':id_cliente'] = $idCliente;
            }
            if ($search) {
                $sql .= " AND (u.nombre LIKE :s1 OR u.apellido LIKE :s2 OR u.rut LIKE :s3 OR u.email LIKE :s4)";
                $params[':s1'] = "%{$search}%";
                $params[':s2'] = "%{$search}%";
                $params[':s3'] = "%{$search}%";
                $params[':s4'] = "%{$search}%";
            }

            $sql .= " GROUP BY cl.id_cliente ORDER BY cl.id_cliente DESC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $clientes = $stmt->fetchAll();

            if ($idCliente) {
                $cliente = $clientes[0] ?? null;
                if (!$cliente) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Cliente no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                echo json_encode(['success' => true, 'data' => $cliente], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'message' => 'Clientes obtenidos correctamente.',
                'data' => $clientes
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PUT / PATCH: Actualizar Cliente y Usuario Relacionado ─────────
        case 'PUT':
        case 'PATCH':
            $idCliente = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_cliente']) ? (int)$_GET['id_cliente'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true) ?? [];

            if (!$idCliente && isset($data['id_cliente'])) {
                $idCliente = (int)$data['id_cliente'];
            } elseif (!$idCliente && isset($data['id'])) {
                $idCliente = (int)$data['id'];
            }

            if (!$idCliente) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de cliente no especificado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Obtener el registro del cliente para conocer su id_usuario
            $stmtCheck = $db->prepare("SELECT id_cliente, id_usuario, direccion, comuna, notas FROM clientes WHERE id_cliente = :id_cliente");
            $stmtCheck->execute([':id_cliente' => $idCliente]);
            $currentClient = $stmtCheck->fetch();

            if (!$currentClient) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'Cliente no encontrado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $idUsuario = (int)$currentClient['id_usuario'];

            $db->beginTransaction();

            // 1. Actualizar datos en la tabla usuarios si se enviaron
            $userFields = [];
            $userParams = [':id_usuario' => $idUsuario];

            if (isset($data['nombre'])) {
                $nomTrim = trim((string)$data['nombre']);
                if ($nomTrim === '') {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El nombre no puede estar vacío.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                if (mb_strlen($nomTrim, 'UTF-8') > 100) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El nombre no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $userFields[] = "nombre = :nombre";
                $userParams[':nombre'] = $nomTrim;
            }
            if (isset($data['apellido'])) {
                $apeTrim = trim((string)$data['apellido']);
                if ($apeTrim === '') {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El apellido no puede estar vacío.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                if (mb_strlen($apeTrim, 'UTF-8') > 100) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El apellido no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $userFields[] = "apellido = :apellido";
                $userParams[':apellido'] = $apeTrim;
            }
            if (isset($data['rut'])) {
                $rutRaw = trim((string)$data['rut']);
                if ($rutRaw === '') {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El RUT no puede estar vacío.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if (mb_strlen($rutRaw, 'UTF-8') > 20) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El RUT no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if (!validarRutChileno($rutRaw)) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El RUT ingresado no es válido.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $rutFormateado = formatearRutChileno($rutRaw);
                $rutLimpio = limpiarRutChileno($rutRaw);

                $stmtRut = $db->prepare("
                    SELECT id_usuario FROM usuarios 
                    WHERE (REPLACE(REPLACE(rut, '.', ''), '-', '') = :clean 
                       OR rut = :format 
                       OR rut = :raw)
                      AND id_usuario != :id_usuario
                    LIMIT 1
                ");
                $stmtRut->execute([
                    ':clean'      => $rutLimpio,
                    ':format'     => $rutFormateado,
                    ':raw'        => $rutRaw,
                    ':id_usuario' => $idUsuario
                ]);
                if ($stmtRut->fetch()) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(409);
                    echo json_encode(['success' => false, 'message' => 'El RUT ya está registrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $userFields[] = "rut = :rut";
                $userParams[':rut'] = $rutFormateado;
            }
            if (isset($data['email']) || isset($data['correo'])) {
                $em = trim((string)($data['email'] ?? $data['correo']));
                if (!empty($em)) {
                    if (mb_strlen($em, 'UTF-8') > 150) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'El correo electrónico no puede exceder los 150 caracteres.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $stmtEmail = $db->prepare("SELECT id_usuario FROM usuarios WHERE email = :email AND id_usuario != :id_usuario");
                    $stmtEmail->execute([':email' => $em, ':id_usuario' => $idUsuario]);
                    if ($stmtEmail->fetch()) {
                        if ($db->inTransaction()) {
                            $db->rollBack();
                        }
                        http_response_code(409);
                        echo json_encode(['success' => false, 'message' => 'El correo electrónico ya está registrado.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                }
                $userFields[] = "email = :email";
                $userParams[':email'] = $em;
            }
            if (isset($data['telefono'])) {
                $telTrim = trim((string)$data['telefono']);
                if (!empty($telTrim) && mb_strlen($telTrim, 'UTF-8') > 25) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El teléfono no puede exceder los 25 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $userFields[] = "telefono = :telefono";
                $userParams[':telefono'] = $telTrim;
            }

            if (!empty($userFields)) {
                $sqlUser = "UPDATE usuarios SET " . implode(', ', $userFields) . " WHERE id_usuario = :id_usuario";
                $stmtU = $db->prepare($sqlUser);
                $stmtU->execute($userParams);
            }

            // 2. Actualizar datos en la tabla clientes si se enviaron
            $clientFields = [];
            $clientParams = [':id_cliente' => $idCliente];

            $hasStructuredAddress = isset($data['calle']) || isset($data['numero']) || isset($data['depto_block']);
            $calleVal = isset($data['calle']) ? trim((string)$data['calle']) : ($currentClient['calle'] ?? null);
            $numeroVal = isset($data['numero']) ? trim((string)$data['numero']) : ($currentClient['numero'] ?? null);
            $deptoVal = isset($data['depto_block']) ? trim((string)$data['depto_block']) : ($currentClient['depto_block'] ?? null);

            if (isset($data['region'])) {
                $regVal = trim((string)$data['region']);
                if (mb_strlen($regVal, 'UTF-8') > 100) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La región no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "region = :region";
                $clientParams[':region'] = $regVal;
            }
            if (isset($data['comuna'])) {
                $comVal = trim((string)$data['comuna']);
                if (mb_strlen($comVal, 'UTF-8') > 100) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La comuna no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "comuna = :comuna";
                $clientParams[':comuna'] = $comVal;
            }
            if (isset($data['calle'])) {
                if ($calleVal !== null && mb_strlen($calleVal, 'UTF-8') > 150) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La calle no puede exceder los 150 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "calle = :calle";
                $clientParams[':calle'] = $calleVal;
            }
            if (isset($data['numero'])) {
                if ($numeroVal !== null && mb_strlen($numeroVal, 'UTF-8') > 20) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El número no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "numero = :numero";
                $clientParams[':numero'] = $numeroVal;
            }
            if (isset($data['depto_block'])) {
                if ($deptoVal !== null && mb_strlen($deptoVal, 'UTF-8') > 50) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El departamento o block no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "depto_block = :depto_block";
                $clientParams[':depto_block'] = $deptoVal;
            }

            if ($hasStructuredAddress && ($calleVal !== null || $numeroVal !== null)) {
                $composedDir = trim(implode(' ', array_filter([$calleVal, $numeroVal])));
                if (!empty($deptoVal)) {
                    $composedDir .= ($composedDir !== '' ? ', ' : '') . $deptoVal;
                }
                if (mb_strlen($composedDir, 'UTF-8') > 200) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La dirección no puede exceder los 200 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "direccion = :direccion";
                $clientParams[':direccion'] = $composedDir;
            } elseif (isset($data['direccion'])) {
                $dirVal = trim((string)$data['direccion']);
                if (mb_strlen($dirVal, 'UTF-8') > 200) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La dirección no puede exceder los 200 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "direccion = :direccion";
                $clientParams[':direccion'] = $dirVal;
            }

            if (isset($data['notas'])) {
                $notVal = trim((string)$data['notas']);
                if (mb_strlen($notVal, 'UTF-8') > 2000) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Las notas no pueden exceder los 2000 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $clientFields[] = "notas = :notas";
                $clientParams[':notas'] = $notVal;
            }

            if (!empty($clientFields)) {
                $sqlClient = "UPDATE clientes SET " . implode(', ', $clientFields) . " WHERE id_cliente = :id_cliente";
                $stmtC = $db->prepare($sqlClient);
                $stmtC->execute($clientParams);
            }

            $db->commit();

            echo json_encode([
                'success' => true,
                'message' => 'Cliente y datos de contacto actualizados correctamente.',
                'data' => [
                    'id_cliente' => $idCliente,
                    'id_usuario' => $idUsuario,
                    'campos_usuario' => count($userFields),
                    'campos_cliente' => count($clientFields)
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. POST: Crear Cliente ──────────────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $idUsuario  = isset($data['id_usuario']) ? (int)$data['id_usuario'] : 0;
            $rut        = trim((string)($data['rut'] ?? ''));
            $region     = trim((string)($data['region'] ?? ''));
            $comuna     = trim((string)($data['comuna'] ?? ''));
            $calle      = trim((string)($data['calle'] ?? ''));
            $numero     = trim((string)($data['numero'] ?? ''));
            $deptoBlock = trim((string)($data['depto_block'] ?? ''));
            $direccion  = trim((string)($data['direccion'] ?? ''));
            $notas      = trim((string)($data['notas'] ?? ''));

            if (!$idUsuario) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Debe seleccionar un usuario válido.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // H-04: Validación de longitud UTF-8
            if (!empty($rut) && mb_strlen($rut, 'UTF-8') > 20) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El RUT no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($region) && mb_strlen($region, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La región no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($comuna) && mb_strlen($comuna, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La comuna no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($calle) && mb_strlen($calle, 'UTF-8') > 150) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La calle no puede exceder los 150 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($numero) && mb_strlen($numero, 'UTF-8') > 20) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El número no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($deptoBlock) && mb_strlen($deptoBlock, 'UTF-8') > 50) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El departamento o block no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($direccion) && mb_strlen($direccion, 'UTF-8') > 200) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La dirección no puede exceder los 200 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($notas) && mb_strlen($notas, 'UTF-8') > 2000) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Las notas no pueden exceder los 2000 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar que el usuario exista
            $stmtUserCheck = $db->prepare("SELECT id_usuario, rut, email FROM usuarios WHERE id_usuario = :id_usuario");
            $stmtUserCheck->execute([':id_usuario' => $idUsuario]);
            $userFound = $stmtUserCheck->fetch();
            if (!$userFound) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'El usuario especificado no existe.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar que no tenga ya un cliente asociado
            $stmtClCheck = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario");
            $stmtClCheck->execute([':id_usuario' => $idUsuario]);
            if ($stmtClCheck->fetch()) {
                http_response_code(409);
                echo json_encode(['success' => false, 'message' => 'Este usuario ya está registrado como cliente.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar unicidad y formato de RUT si se envió uno
            $rutFormateado = null;
            if (!empty($rut)) {
                if (!validarRutChileno($rut)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El RUT ingresado no es válido.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $rutFormateado = formatearRutChileno($rut);
                $rutLimpio = limpiarRutChileno($rut);

                $stmtRutCheck = $db->prepare("
                    SELECT id_usuario FROM usuarios 
                    WHERE (REPLACE(REPLACE(rut, '.', ''), '-', '') = :clean 
                       OR rut = :format 
                       OR rut = :raw)
                      AND id_usuario != :id_usuario
                    LIMIT 1
                ");
                $stmtRutCheck->execute([
                    ':clean'      => $rutLimpio,
                    ':format'     => $rutFormateado,
                    ':raw'        => $rut,
                    ':id_usuario' => $idUsuario
                ]);
                if ($stmtRutCheck->fetch()) {
                    http_response_code(409);
                    echo json_encode(['success' => false, 'message' => 'El RUT ya está registrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // Componer direccion consolidada si se enviaron calle y numero
            if ($calle !== '' || $numero !== '') {
                $composed = trim(implode(' ', array_filter([$calle, $numero])));
                if ($deptoBlock !== '') {
                    $composed .= ($composed !== '' ? ', ' : '') . $deptoBlock;
                }
                $direccion = $composed;
            }

            if ($comuna === '') {
                $comuna = 'Puente Alto';
            }
            if ($region === '') {
                $region = 'Región Metropolitana de Santiago';
            }

            $db->beginTransaction();

            if (!empty($rut) && $rutFormateado !== null) {
                // Actualizar RUT del usuario en formato canónico
                $stmtUpdateRut = $db->prepare("UPDATE usuarios SET rut = :rut WHERE id_usuario = :id_usuario");
                $stmtUpdateRut->execute([':rut' => $rutFormateado, ':id_usuario' => $idUsuario]);
            }

            $stmtInsert = $db->prepare("
                INSERT INTO clientes (id_usuario, region, comuna, calle, numero, depto_block, direccion, notas, fecha_creacion)
                VALUES (:id_usuario, :region, :comuna, :calle, :numero, :depto_block, :direccion, :notas, NOW())
            ");
            $stmtInsert->execute([
                ':id_usuario'   => $idUsuario,
                ':region'       => $region !== '' ? $region : null,
                ':comuna'       => $comuna,
                ':calle'        => $calle !== '' ? $calle : null,
                ':numero'       => $numero !== '' ? $numero : null,
                ':depto_block'  => $deptoBlock !== '' ? $deptoBlock : null,
                ':direccion'    => $direccion !== '' ? $direccion : null,
                ':notas'        => $notas !== '' ? $notas : null
            ]);

            $newId = (int)$db->lastInsertId();

            $db->commit();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Cliente registrado exitosamente.',
                'data' => [
                    'id_cliente' => $newId,
                    'id_usuario' => $idUsuario
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Admin Error - Clientes] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Ocurrió un error interno del servidor.'], JSON_UNESCAPED_UNICODE);
}
