<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Gestión y Consulta de Mascotas
 * Endpoints: GET (Listado con tutor, Búsqueda, Filtrado por cliente, Detalle)
 *            POST (Registrar nueva mascota)
 *            PUT (Actualizar datos de mascota existente)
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
require_once dirname(__DIR__) . '/admin/pet_photo_helper.php';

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

$db = getDB();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    switch ($method) {
        case 'GET':
            $idMascota = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $idCliente = isset($_GET['id_cliente']) ? (int)$_GET['id_cliente'] : 0;
            $search    = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            // Detalle de una mascota específica
            if ($idMascota > 0) {
                $stmt = $db->prepare("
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
                        cl.direccion AS direccion_tutor,
                        cl.comuna AS comuna_tutor,
                        CONCAT(u.nombre, ' ', u.apellido) AS nombre_tutor,
                        u.rut AS rut_tutor,
                        u.telefono AS telefono_tutor,
                        u.email AS email_tutor,
                        (
                            SELECT MAX(c.fecha_cita) 
                            FROM citas c 
                            WHERE c.id_mascota = m.id_mascota AND c.estado = 'Completada'
                        ) AS ultima_atencion
                    FROM mascotas m
                    INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
                    INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                    WHERE m.id_mascota = :id
                    LIMIT 1
                ");
                $stmt->execute([':id' => $idMascota]);
                $mascota = $stmt->fetch();

                if (!$mascota) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Mascota no encontrada.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                echo json_encode([
                    'success' => true,
                    'data'    => $mascota
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Listado de mascotas con datos del tutor y última atención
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
                    CONCAT(u.nombre, ' ', u.apellido) AS nombre_tutor,
                    u.rut AS rut_tutor,
                    u.telefono AS telefono_tutor,
                    u.email AS email_tutor,
                    (
                        SELECT MAX(c.fecha_cita) 
                        FROM citas c 
                        WHERE c.id_mascota = m.id_mascota AND c.estado = 'Completada'
                    ) AS ultima_atencion
                FROM mascotas m
                INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
                INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                WHERE 1=1
            ";
            $params = [];

            if ($idCliente > 0) {
                $sql .= " AND m.id_cliente = :id_cliente";
                $params[':id_cliente'] = $idCliente;
            }

            if (!empty($search)) {
                $sql .= " AND (
                    m.nombre LIKE :s1 
                    OR m.especie LIKE :s2 
                    OR m.raza LIKE :s3 
                    OR u.nombre LIKE :s4 
                    OR u.apellido LIKE :s5
                    OR CONCAT(u.nombre, ' ', u.apellido) LIKE :s6
                    OR m.microchip LIKE :s7
                )";
                $params[':s1'] = "%{$search}%";
                $params[':s2'] = "%{$search}%";
                $params[':s3'] = "%{$search}%";
                $params[':s4'] = "%{$search}%";
                $params[':s5'] = "%{$search}%";
                $params[':s6'] = "%{$search}%";
                $params[':s7'] = "%{$search}%";
            }

            $sql .= " ORDER BY m.id_mascota DESC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $mascotas = $stmt->fetchAll();

            echo json_encode([
                'success' => true,
                'total'   => count($mascotas),
                'data'    => $mascotas
            ], JSON_UNESCAPED_UNICODE);
            break;

        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data) || empty($data)) {
                $data = $_POST;
            }

            $idCliente      = isset($data['id_cliente']) ? (int)$data['id_cliente'] : 0;
            $nombre         = trim((string)($data['nombre'] ?? ''));
            $especie        = trim((string)($data['especie'] ?? ''));
            $raza           = trim((string)($data['raza'] ?? ''));
            $sexo           = trim((string)($data['sexo'] ?? ''));
            $fechaNac       = trim((string)($data['fecha_nacimiento'] ?? ''));
            $pesoKgRaw      = $data['peso_kg'] ?? null;
            $color          = trim((string)($data['color'] ?? ''));
            $microchip      = trim((string)($data['microchip'] ?? ''));
            $alergiasNotas  = trim((string)($data['alergias_notas'] ?? ''));
            $estado         = trim((string)($data['estado'] ?? 'activo'));
            $fotoUrlParam   = trim((string)($data['foto_url'] ?? ''));

            // 1. Validar campos obligatorios
            if ($idCliente <= 0 || empty($nombre) || empty($especie) || empty($raza) || empty($sexo)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Cliente, nombre, especie, raza y sexo son obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validaciones defensivas de longitud de columnas MariaDB (POST)
            if (mb_strlen($nombre, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre de la mascota no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($especie, 'UTF-8') > 50) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La especie no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($raza, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La raza no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($color !== '' && mb_strlen($color, 'UTF-8') > 60) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El color no puede exceder los 60 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($microchip !== '' && mb_strlen($microchip, 'UTF-8') > 50) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El microchip no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($fotoUrlParam !== '' && mb_strlen($fotoUrlParam, 'UTF-8') > 255) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La URL de la fotografía no puede exceder los 255 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Validar sexo conforme al ENUM ('Macho', 'Hembra')
            if ($sexo !== 'Macho' && $sexo !== 'Hembra') {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => "El campo sexo debe ser 'Macho' o 'Hembra'."
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Validar fecha de nacimiento si viene informada
            if ($fechaNac !== '') {
                $d = DateTime::createFromFormat('Y-m-d', $fechaNac);
                if (!$d || $d->format('Y-m-d') !== $fechaNac) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El formato de fecha de nacimiento debe ser YYYY-MM-DD.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                if ($fechaNac > date('Y-m-d')) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'La fecha de nacimiento no puede ser una fecha futura.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // 4. Validar peso si viene informado
            $pesoKg = null;
            if ($pesoKgRaw !== null && trim((string)$pesoKgRaw) !== '') {
                if (!is_numeric($pesoKgRaw) || (float)$pesoKgRaw <= 0 || (float)$pesoKgRaw > 150) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El peso debe ser un número válido mayor a 0 y menor a 150 kg.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $pesoKg = round((float)$pesoKgRaw, 2);
            }

            // 5. Validar que el cliente exista en la base de datos
            $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_cliente = :id LIMIT 1");
            $stmtCli->execute([':id' => $idCliente]);
            if (!$stmtCli->fetchColumn()) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Cliente no encontrado en el sistema.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 6. Validar unicidad de microchip si viene informado
            if ($microchip === '') {
                $microchip = null;
            } else {
                $stmtChip = $db->prepare("SELECT id_mascota FROM mascotas WHERE microchip = :chip LIMIT 1");
                $stmtChip->execute([':chip' => $microchip]);
                if ($stmtChip->fetchColumn()) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Ya existe una mascota registrada con ese número de microchip.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // 7. Procesar fotografía
            $fotoUrl = null;
            if (isset($_FILES['foto']) && is_array($_FILES['foto']) && ($_FILES['foto']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
                try {
                    $fotoUrl = saveUploadedPetPhoto($_FILES['foto']);
                } catch (RuntimeException $e) {
                    error_log('[PetLand Recepción Warning - Foto Mascota]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => $e->getMessage()
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif ($fotoUrlParam !== '') {
                $fotoUrl = $fotoUrlParam;
            } else {
                if (function_exists('resolveDefaultPetPhoto')) {
                    $fotoUrl = resolveDefaultPetPhoto($especie, $raza);
                }
            }

            // 8. Normalizar estado
            if (!in_array($estado, ['activo', 'fallecido', 'inactivo'], true)) {
                $estado = 'activo';
            }

            // 9. Inserción atómica en MySQL
            $db->beginTransaction();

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
                    microchip,
                    foto_url,
                    alergias_notas,
                    estado,
                    fecha_creacion
                ) VALUES (
                    :id_cliente,
                    :nombre,
                    :especie,
                    :raza,
                    :sexo,
                    :fecha_nac,
                    :peso_kg,
                    :color,
                    :microchip,
                    :foto_url,
                    :notas,
                    :estado,
                    NOW()
                )
            ");

            $stmtInsert->execute([
                ':id_cliente'  => $idCliente,
                ':nombre'      => $nombre,
                ':especie'     => $especie,
                ':raza'        => $raza,
                ':sexo'        => $sexo,
                ':fecha_nac'   => $fechaNac !== '' ? $fechaNac : null,
                ':peso_kg'     => $pesoKg,
                ':color'       => $color !== '' ? $color : null,
                ':microchip'   => $microchip,
                ':foto_url'    => $fotoUrl,
                ':notas'       => $alergiasNotas !== '' ? $alergiasNotas : null,
                ':estado'      => $estado
            ]);

            $nuevoIdMascota = (int)$db->lastInsertId();
            $db->commit();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Mascota registrada exitosamente.',
                'data' => [
                    'id_mascota'       => $nuevoIdMascota,
                    'id_cliente'       => $idCliente,
                    'nombre'           => $nombre,
                    'especie'          => $especie,
                    'raza'             => $raza,
                    'sexo'             => $sexo,
                    'fecha_nacimiento' => $fechaNac !== '' ? $fechaNac : null,
                    'peso_kg'          => $pesoKg,
                    'color'            => $color !== '' ? $color : null,
                    'microchip'        => $microchip,
                    'foto_url'         => $fotoUrl,
                    'alergias_notas'   => $alergiasNotas !== '' ? $alergiasNotas : null,
                    'estado'           => $estado
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── PUT: Actualizar Datos de Mascota Existente ─────────────────────────
        case 'PUT':
            $idMascota = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $rawInput = file_get_contents('php://input');
            $data = json_decode((string)$rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            if ($idMascota <= 0 && isset($data['id_mascota'])) {
                $idMascota = (int)$data['id_mascota'];
            }
            if ($idMascota <= 0 && isset($data['id'])) {
                $idMascota = (int)$data['id'];
            }

            if ($idMascota <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Identificador de mascota inválido o no especificado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 1. Verificar existencia del paciente en MySQL
            $stmtExist = $db->prepare("
                SELECT id_mascota, id_cliente, nombre, especie, raza, sexo, fecha_nacimiento, peso_kg, color, microchip, alergias_notas, foto_url, estado 
                FROM mascotas 
                WHERE id_mascota = :id 
                LIMIT 1
            ");
            $stmtExist->execute([':id' => $idMascota]);
            $mascotaExist = $stmtExist->fetch(PDO::FETCH_ASSOC);

            if (!$mascotaExist) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Paciente no encontrado en el sistema.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Extraer y sanitizar campos recibidos
            $nombre    = isset($data['nombre']) ? trim((string)$data['nombre']) : (string)$mascotaExist['nombre'];
            $especie   = isset($data['especie']) ? trim((string)$data['especie']) : (string)$mascotaExist['especie'];
            $raza      = isset($data['raza']) ? trim((string)$data['raza']) : (string)$mascotaExist['raza'];
            $sexo      = isset($data['sexo']) ? trim((string)$data['sexo']) : (string)$mascotaExist['sexo'];
            $color     = isset($data['color']) ? trim((string)$data['color']) : (string)($mascotaExist['color'] ?? '');
            $microchip = isset($data['microchip']) ? trim((string)$data['microchip']) : (string)($mascotaExist['microchip'] ?? '');
            $alergiasNotas = isset($data['alergias_notas']) 
                ? trim((string)$data['alergias_notas']) 
                : (isset($data['notas']) ? trim((string)$data['notas']) : (string)($mascotaExist['alergias_notas'] ?? ''));
            $estado    = isset($data['estado']) ? trim((string)$data['estado']) : (string)$mascotaExist['estado'];

            $idCliente = isset($data['id_cliente']) && (int)$data['id_cliente'] > 0 
                ? (int)$data['id_cliente'] 
                : (int)$mascotaExist['id_cliente'];

            // 3. Validaciones obligatorias
            if (empty($nombre) || empty($especie) || empty($raza) || empty($sexo)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Nombre, especie, raza y sexo son campos obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validaciones defensivas de longitud de columnas MariaDB (PUT)
            if (mb_strlen($nombre, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre de la mascota no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($especie, 'UTF-8') > 50) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La especie no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($raza, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La raza no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($color !== '' && mb_strlen($color, 'UTF-8') > 60) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El color no puede exceder los 60 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($microchip !== '' && mb_strlen($microchip, 'UTF-8') > 50) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El microchip no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (isset($data['foto_url']) && mb_strlen(trim((string)$data['foto_url']), 'UTF-8') > 255) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La URL de la fotografía no puede exceder los 255 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Normalizar y validar sexo
            if ($sexo !== 'Macho' && $sexo !== 'Hembra') {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => "El campo sexo debe ser 'Macho' o 'Hembra'."
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar fecha de nacimiento
            $fechaNac = isset($data['fecha_nacimiento']) 
                ? trim((string)$data['fecha_nacimiento']) 
                : (isset($data['fecha_nac']) ? trim((string)$data['fecha_nac']) : (string)($mascotaExist['fecha_nacimiento'] ?? ''));

            if ($fechaNac !== '') {
                $d = DateTime::createFromFormat('Y-m-d', $fechaNac);
                if (!$d || $d->format('Y-m-d') !== $fechaNac) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El formato de fecha de nacimiento debe ser YYYY-MM-DD.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                if ($fechaNac > date('Y-m-d')) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'La fecha de nacimiento no puede ser una fecha futura.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } else {
                $fechaNac = null;
            }

            // Validar peso
            $pesoKg = null;
            $pesoRaw = $data['peso_kg'] ?? ($data['peso'] ?? $mascotaExist['peso_kg']);
            if ($pesoRaw !== null && trim((string)$pesoRaw) !== '') {
                if (!is_numeric($pesoRaw) || (float)$pesoRaw <= 0 || (float)$pesoRaw > 150) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El peso debe ser un número válido mayor a 0 y menor a 150 kg.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $pesoKg = round((float)$pesoRaw, 2);
            }

            // Validar existencia del tutor/cliente si se cambia
            if ($idCliente !== (int)$mascotaExist['id_cliente']) {
                $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_cliente = :id LIMIT 1");
                $stmtCli->execute([':id' => $idCliente]);
                if (!$stmtCli->fetchColumn()) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'El tutor especificado no existe en el sistema.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // Validar unicidad de microchip excluyendo la propia mascota
            if ($microchip === '') {
                $microchip = null;
            } else {
                $stmtChip = $db->prepare("SELECT id_mascota FROM mascotas WHERE microchip = :chip AND id_mascota != :id LIMIT 1");
                $stmtChip->execute([':chip' => $microchip, ':id' => $idMascota]);
                if ($stmtChip->fetchColumn()) {
                    http_response_code(409);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Ya existe otra mascota registrada con ese número de microchip.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // Validar estado
            if (!in_array($estado, ['activo', 'fallecido', 'inactivo'], true)) {
                $estado = (string)($mascotaExist['estado'] ?? 'activo');
            }

            // Manejo de foto_url si se envía
            $fotoUrl = isset($data['foto_url']) && trim((string)$data['foto_url']) !== '' 
                ? trim((string)$data['foto_url']) 
                : $mascotaExist['foto_url'];

            // 4. Actualización atómica en MySQL
            $db->beginTransaction();

            $stmtUpdate = $db->prepare("
                UPDATE mascotas SET
                    id_cliente = :id_cliente,
                    nombre = :nombre,
                    especie = :especie,
                    raza = :raza,
                    sexo = :sexo,
                    fecha_nacimiento = :fecha_nac,
                    peso_kg = :peso_kg,
                    color = :color,
                    microchip = :microchip,
                    foto_url = :foto_url,
                    alergias_notas = :notas,
                    estado = :estado
                WHERE id_mascota = :id
            ");

            $stmtUpdate->execute([
                ':id_cliente' => $idCliente,
                ':nombre'     => $nombre,
                ':especie'    => $especie,
                ':raza'       => $raza,
                ':sexo'       => $sexo,
                ':fecha_nac'  => $fechaNac,
                ':peso_kg'    => $pesoKg,
                ':color'      => $color !== '' ? $color : null,
                ':microchip'  => $microchip,
                ':foto_url'   => $fotoUrl,
                ':notas'      => $alergiasNotas !== '' ? $alergiasNotas : null,
                ':estado'     => $estado,
                ':id'         => $idMascota
            ]);

            $db->commit();

            echo json_encode([
                'success' => true,
                'message' => 'Datos de la mascota actualizados exitosamente.',
                'data' => [
                    'id_mascota'       => $idMascota,
                    'id_cliente'       => $idCliente,
                    'nombre'           => $nombre,
                    'especie'          => $especie,
                    'raza'             => $raza,
                    'sexo'             => $sexo,
                    'fecha_nacimiento' => $fechaNac,
                    'peso_kg'          => $pesoKg,
                    'color'            => $color !== '' ? $color : null,
                    'microchip'        => $microchip,
                    'foto_url'         => $fotoUrl,
                    'alergias_notas'   => $alergiasNotas !== '' ? $alergiasNotas : null,
                    'estado'           => $estado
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
    if (isset($db) && $db instanceof PDO && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Recepción Error - Mascotas] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
