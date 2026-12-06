<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Catálogo y Registro de Mascotas
 * Lista, consulta y registra mascotas vinculadas exclusivamente al cliente en sesión activa.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../admin/pet_photo_helper.php';
require_once __DIR__ . '/../auth/session.php';
verificarCSRFToken();

if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'Sesión no iniciada. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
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
    // 1. Obtener id_cliente vinculado al usuario en sesión
    $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
    $stmtCli->execute([':id_usuario' => $idUsuario]);
    $idCliente = $stmtCli->fetchColumn();

    if (!$idCliente) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'El usuario no tiene una ficha de cliente activa en el sistema.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $idCliente = (int)$idCliente;

    switch ($method) {
        // ── A. GET: Listar o Consultar Mascotas del Cliente ───────────────────
        case 'GET':
            $idMascota = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : 0);

            if ($idMascota > 0) {
                $stmtSingle = $db->prepare("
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
                        m.fecha_creacion
                    FROM mascotas m
                    WHERE m.id_mascota = :id_mascota AND m.id_cliente = :id_cliente AND m.estado = 'activo'
                    LIMIT 1
                ");
                $stmtSingle->execute([':id_mascota' => $idMascota, ':id_cliente' => $idCliente]);
                $mascota = $stmtSingle->fetch();

                if (!$mascota) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Mascota no encontrada o no pertenece a tu cuenta.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                echo json_encode(['success' => true, 'data' => $mascota], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Listado completo de mascotas activas del cliente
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
                    (
                        SELECT DATE_FORMAT(MAX(f.fecha_atencion), '%d/%m/%Y')
                        FROM fichas_clinicas f
                        WHERE f.id_mascota = m.id_mascota
                    ) AS ultima_atencion
                FROM mascotas m
                WHERE m.id_cliente = :id_cliente AND m.estado = 'activo'
                ORDER BY m.id_mascota ASC
            ";

            $stmt = $db->prepare($sql);
            $stmt->execute([':id_cliente' => $idCliente]);
            $mascotas = $stmt->fetchAll();

            echo json_encode([
                'success' => true,
                'data'    => $mascotas
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── B. POST: Registrar Nueva Mascota vinculada al Cliente ─────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $nombre         = isset($data['nombre']) ? trim((string)$data['nombre']) : (isset($data['mascota_nombre']) ? trim((string)$data['mascota_nombre']) : '');
            $especie        = isset($data['especie']) ? trim((string)$data['especie']) : (isset($data['mascota_especie']) ? trim((string)$data['mascota_especie']) : '');
            $raza           = isset($data['raza']) ? trim((string)$data['raza']) : (isset($data['mascota_raza']) ? trim((string)$data['mascota_raza']) : 'Mestizo');
            $sexo           = isset($data['sexo']) ? trim((string)$data['sexo']) : (isset($data['mascota_sexo']) ? trim((string)$data['mascota_sexo']) : 'Macho');
            $pesoRaw        = isset($data['peso_kg']) ? $data['peso_kg'] : (isset($data['peso']) ? $data['peso'] : (isset($data['mascota_peso']) ? $data['mascota_peso'] : null));
            $edadRaw        = isset($data['edad']) ? $data['edad'] : (isset($data['edad_aproximada']) ? $data['edad_aproximada'] : null);
            $color          = isset($data['color']) ? trim((string)$data['color']) : (isset($data['mascota_color']) ? trim((string)$data['mascota_color']) : null);
            $alergiasNotas  = isset($data['alergias_notas']) ? trim((string)$data['alergias_notas']) : (isset($data['observaciones']) ? trim((string)$data['observaciones']) : null);

            // Validaciones básicas obligatorias
            if (empty($nombre)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El nombre de la mascota es obligatorio.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (empty($especie)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La especie de la mascota es obligatoria (ej: Canino, Felino).'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Normalizar sexo
            $sexoNorm = (strcasecmp($sexo, 'Hembra') === 0) ? 'Hembra' : 'Macho';

            // Normalizar peso
            $pesoKg = null;
            if ($pesoRaw !== null && is_numeric($pesoRaw) && (float)$pesoRaw > 0) {
                $pesoKg = (float)$pesoRaw;
            }

            // Normalizar fecha de nacimiento a partir de edad o fecha directa
            $fechaNacimiento = null;
            if ($edadRaw !== null && $edadRaw !== '' && is_numeric($edadRaw)) {
                $anios = max(0, min(35, (int)$edadRaw));
                $fechaNacimiento = date('Y-m-d', strtotime("-{$anios} years"));
            } elseif (!empty($data['fecha_nacimiento'])) {
                $fechaNacimiento = (string)$data['fecha_nacimiento'];
            }

            // Procesar fotografía de mascota si fue enviada en $_FILES o foto_url
            $fotoUrl = null;
            if (isset($_FILES['foto']) && is_array($_FILES['foto']) && $_FILES['foto']['error'] !== UPLOAD_ERR_NO_FILE) {
                try {
                    $fotoUrl = saveUploadedPetPhoto($_FILES['foto']);
                } catch (RuntimeException $e) {
                    error_log('[PetLand Cliente Warning - Foto Mascota]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => $e->getMessage()
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif (!empty($data['foto_url'])) {
                $fotoUrl = trim((string)$data['foto_url']);
            }

            // Validar que el tutor no posea ya una mascota activa con el mismo nombre normalizado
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

            $stmtInsert = $db->prepare("
                INSERT INTO mascotas (
                    id_cliente,
                    nombre,
                    especie,
                    raza,
                    sexo,
                    fecha_nacimiento,
                    peso_kg,
                    color,
                    alergias_notas,
                    foto_url,
                    estado,
                    fecha_creacion
                ) VALUES (
                    :id_cliente,
                    :nombre,
                    :especie,
                    :raza,
                    :sexo,
                    :fecha_nacimiento,
                    :peso_kg,
                    :color,
                    :alergias_notas,
                    :foto_url,
                    'activo',
                    NOW()
                )
            ");

            $stmtInsert->execute([
                ':id_cliente'        => $idCliente,
                ':nombre'            => $nombre,
                ':especie'           => $especie,
                ':raza'              => !empty($raza) ? $raza : 'Mestizo',
                ':sexo'              => $sexoNorm,
                ':fecha_nacimiento'  => $fechaNacimiento,
                ':peso_kg'           => $pesoKg,
                ':color'             => !empty($color) ? $color : null,
                ':alergias_notas'    => !empty($alergiasNotas) ? $alergiasNotas : null,
                ':foto_url'          => $fotoUrl
            ]);

            $idMascotaCreada = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => "Mascota '{$nombre}' registrada exitosamente.",
                'data'    => [
                    'id_mascota'       => $idMascotaCreada,
                    'id_cliente'       => $idCliente,
                    'nombre'           => $nombre,
                    'especie'          => $especie,
                    'raza'             => !empty($raza) ? $raza : 'Mestizo',
                    'sexo'             => $sexoNorm,
                    'fecha_nacimiento' => $fechaNacimiento,
                    'peso_kg'          => $pesoKg,
                    'foto_url'         => $fotoUrl
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── C. PUT / PATCH: Modificar Mascota vinculada al Cliente ───────────
        case 'PUT':
        case 'PATCH':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = [];
            }

            $idMascota = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : 0);
            if ($idMascota <= 0 && isset($data['id_mascota'])) {
                $idMascota = (int)$data['id_mascota'];
            } elseif ($idMascota <= 0 && isset($data['id'])) {
                $idMascota = (int)$data['id'];
            }

            if ($idMascota <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Identificador de mascota inválido o no proporcionado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Verificar existencia de la mascota
            $stmtMasc = $db->prepare("SELECT * FROM mascotas WHERE id_mascota = :id LIMIT 1");
            $stmtMasc->execute([':id' => $idMascota]);
            $mascotaActual = $stmtMasc->fetch(PDO::FETCH_ASSOC);

            if (!$mascotaActual) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Mascota no encontrada en el sistema.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Aislamiento estricto IDOR: verificar que pertenece al cliente autenticado
            if ((int)$mascotaActual['id_cliente'] !== $idCliente) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes autorización para editar esta mascota.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Extraer y validar campos permitidos para el tutor
            $nombre        = isset($data['nombre']) ? trim((string)$data['nombre']) : (isset($data['mascota_nombre']) ? trim((string)$data['mascota_nombre']) : (string)$mascotaActual['nombre']);
            $especie       = isset($data['especie']) ? trim((string)$data['especie']) : (isset($data['mascota_especie']) ? trim((string)$data['mascota_especie']) : (string)$mascotaActual['especie']);
            $raza          = isset($data['raza']) ? trim((string)$data['raza']) : (isset($data['mascota_raza']) ? trim((string)$data['mascota_raza']) : (string)($mascotaActual['raza'] ?? 'Mestizo'));
            $sexo          = isset($data['sexo']) ? trim((string)$data['sexo']) : (isset($data['mascota_sexo']) ? trim((string)$data['mascota_sexo']) : (string)($mascotaActual['sexo'] ?? 'Macho'));
            $color         = array_key_exists('color', $data) ? (trim((string)$data['color']) !== '' ? trim((string)$data['color']) : null) : ($mascotaActual['color'] ?? null);
            $alergiasNotas = array_key_exists('alergias_notas', $data) ? (trim((string)$data['alergias_notas']) !== '' ? trim((string)$data['alergias_notas']) : null) : (isset($data['observaciones']) ? (trim((string)$data['observaciones']) !== '' ? trim((string)$data['observaciones']) : null) : ($mascotaActual['alergias_notas'] ?? null));

            // Validaciones obligatorias
            if (empty($nombre)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El nombre de la mascota no puede estar vacío.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (empty($especie)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'La especie de la mascota es obligatoria.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar peso si fue enviado
            $pesoKg = $mascotaActual['peso_kg'] !== null ? (float)$mascotaActual['peso_kg'] : null;
            if (array_key_exists('peso_kg', $data) || array_key_exists('peso', $data) || array_key_exists('mascota_peso', $data)) {
                $pesoRaw = $data['peso_kg'] ?? ($data['peso'] ?? ($data['mascota_peso'] ?? null));
                if ($pesoRaw === null || $pesoRaw === '') {
                    $pesoKg = null;
                } elseif (!is_numeric($pesoRaw) || (float)$pesoRaw <= 0) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El peso debe ser un número positivo válido.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                } else {
                    $pesoKg = round((float)$pesoRaw, 2);
                }
            }

            // Normalizar sexo
            $sexoNorm = (strcasecmp($sexo, 'Hembra') === 0) ? 'Hembra' : 'Macho';

            // Fecha de nacimiento
            $fechaNacimiento = $mascotaActual['fecha_nacimiento'];
            if (array_key_exists('fecha_nacimiento', $data)) {
                $fechaNacimiento = !empty($data['fecha_nacimiento']) ? (string)$data['fecha_nacimiento'] : null;
            } elseif (isset($data['edad']) && is_numeric($data['edad'])) {
                $anios = max(0, min(35, (int)$data['edad']));
                $fechaNacimiento = date('Y-m-d', strtotime("-{$anios} years"));
            }

            // Fotografía
            $fotoUrl = $mascotaActual['foto_url'];
            if (!empty($data['foto_url'])) {
                $fotoUrl = trim((string)$data['foto_url']);
            } elseif (empty($fotoUrl)) {
                $fotoUrl = resolveDefaultPetPhoto($especie, !empty($raza) ? $raza : 'Mestizo');
            }

            // Validar que no exista otra mascota activa con el mismo nombre para este cliente
            $stmtDupCheck = $db->prepare("
                SELECT id_mascota FROM mascotas 
                WHERE id_cliente = :id_cliente 
                  AND LOWER(TRIM(nombre)) = LOWER(TRIM(:nombre))
                  AND id_mascota != :id_mascota
                  AND estado = 'activo'
                LIMIT 1
            ");
            $stmtDupCheck->execute([
                ':id_cliente' => $idCliente,
                ':nombre'     => $nombre,
                ':id_mascota' => $idMascota
            ]);
            if ($stmtDupCheck->fetchColumn()) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Ya tienes otra mascota registrada con ese nombre.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Actualizar datos de la mascota
            $stmtUpdate = $db->prepare("
                UPDATE mascotas SET
                    nombre = :nombre,
                    especie = :especie,
                    raza = :raza,
                    sexo = :sexo,
                    fecha_nacimiento = :fecha_nacimiento,
                    peso_kg = :peso_kg,
                    color = :color,
                    alergias_notas = :alergias_notas,
                    foto_url = :foto_url
                WHERE id_mascota = :id_mascota AND id_cliente = :id_cliente
            ");
            $stmtUpdate->execute([
                ':nombre'           => $nombre,
                ':especie'          => $especie,
                ':raza'             => !empty($raza) ? $raza : 'Mestizo',
                ':sexo'             => $sexoNorm,
                ':fecha_nacimiento' => $fechaNacimiento,
                ':peso_kg'          => $pesoKg,
                ':color'            => $color,
                ':alergias_notas'   => $alergiasNotas,
                ':foto_url'         => $fotoUrl,
                ':id_mascota'       => $idMascota,
                ':id_cliente'       => $idCliente
            ]);

            echo json_encode([
                'success' => true,
                'message' => "Mascota '{$nombre}' actualizada exitosamente.",
                'data'    => [
                    'id_mascota'       => $idMascota,
                    'id_cliente'       => $idCliente,
                    'nombre'           => $nombre,
                    'especie'          => $especie,
                    'raza'             => !empty($raza) ? $raza : 'Mestizo',
                    'sexo'             => $sexoNorm,
                    'fecha_nacimiento' => $fechaNacimiento,
                    'peso_kg'          => $pesoKg,
                    'color'            => $color,
                    'alergias_notas'   => $alergiasNotas,
                    'foto_url'         => $fotoUrl
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método HTTP no permitido.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    error_log("[PetLand Mascotas Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno al procesar la solicitud de mascotas. Por favor intenta nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
}
