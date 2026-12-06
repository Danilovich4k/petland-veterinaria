<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Profesionales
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
 * Valida y guarda de forma segura una fotografía de profesional en assets/images/profesionales/uploads/.
 * @param array $file Entrada de $_FILES['...']
 * @return string Ruta relativa del archivo guardado (ej. 'assets/images/profesionales/uploads/profesional-xxx.jpg')
 * @throws RuntimeException si la validación falla
 */
function saveUploadedProfessionalPhoto(array $file): string
{
    if (!isset($file['error']) || is_array($file['error'])) {
        throw new RuntimeException('Parámetros de archivo inválidos.');
    }

    switch ($file['error']) {
        case UPLOAD_ERR_OK:
            break;
        case UPLOAD_ERR_NO_FILE:
            throw new RuntimeException('No se envió ningún archivo.');
        case UPLOAD_ERR_INI_SIZE:
        case UPLOAD_ERR_FORM_SIZE:
            throw new RuntimeException('El archivo excede el tamaño máximo permitido por el servidor (5 MB).');
        default:
            throw new RuntimeException('Error al subir el archivo de fotografía.');
    }

    if ($file['size'] > 5242880) { // 5 MB
        throw new RuntimeException('El tamaño del archivo excede el límite máximo de 5 MB.');
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = $finfo->file($file['tmp_name']);

    $allowedMimes = [
        'image/jpeg' => 'jpg',
        'image/pjpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp'
    ];

    if (!isset($allowedMimes[$mime])) {
        throw new RuntimeException('Formato de imagen no permitido. Solo se aceptan JPG, PNG y WEBP.');
    }

    $ext = $allowedMimes[$mime];

    $origName = strtolower((string)($file['name'] ?? ''));
    $origExt  = pathinfo($origName, PATHINFO_EXTENSION);
    $validExts = ['jpg', 'jpeg', 'png', 'webp'];
    $forbiddenExtensions = ['php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'php8', 'phps', 'pht', 'phar', 'js', 'html', 'htm', 'exe', 'bat', 'cmd', 'sh', 'bash', 'pl', 'py', 'cgi', 'asp', 'aspx', 'jsp', 'svg'];

    if (!in_array($origExt, $validExts, true)) {
        throw new RuntimeException('Extensión de archivo no permitida.');
    }

    $nameParts = explode('.', $origName);
    if (count($nameParts) > 2) {
        foreach (array_slice($nameParts, 0, -1) as $part) {
            if (in_array($part, $forbiddenExtensions, true)) {
                throw new RuntimeException('Formato de archivo no permitido (doble extensión rechazada).');
            }
        }
    }

    $uploadDir = __DIR__ . '/../../assets/images/profesionales/uploads';
    if (!is_dir($uploadDir)) {
        if (!@mkdir($uploadDir, 0777, true) && !is_dir($uploadDir)) {
            throw new RuntimeException('No se pudo crear el directorio de destino para la fotografía.');
        }
    }

    $uniqueId = sprintf('profesional-%s-%s.%s', date('YmdHis'), bin2hex(random_bytes(6)), $ext);
    $destination = $uploadDir . '/' . $uniqueId;

    if (!move_uploaded_file($file['tmp_name'], $destination) && !copy($file['tmp_name'], $destination)) {
        throw new RuntimeException('Error al guardar la fotografía en el servidor.');
    }

    // Copia redundante en img/profesionales/uploads para compatibilidad amplia
    $altUploadDir = __DIR__ . '/../../img/profesionales/uploads';
    if (!is_dir($altUploadDir)) {
        @mkdir($altUploadDir, 0777, true);
    }
    if (is_dir($altUploadDir)) {
        @copy($destination, $altUploadDir . '/' . $uniqueId);
    }

    return 'assets/images/profesionales/uploads/' . $uniqueId;
}

/**
 * Valida y guarda una fotografía de profesional enviada como Base64 (data:image/...).
 */
function saveBase64ProfessionalPhoto(string $base64Data): string
{
    if (!preg_match('/^data:image\/(jpeg|pjpeg|png|webp);base64,/', $base64Data, $matches)) {
        throw new RuntimeException('Formato de fotografía Base64 no permitido. Solo se aceptan JPG, PNG y WEBP.');
    }
    $mimeExt = $matches[1];
    $ext = ($mimeExt === 'jpeg' || $mimeExt === 'pjpeg') ? 'jpg' : $mimeExt;

    $rawBase64 = preg_replace('/^data:image\/(jpeg|pjpeg|png|webp);base64,/', '', $base64Data);
    $decoded = base64_decode($rawBase64, true);
    if ($decoded === false) {
        throw new RuntimeException('Error al decodificar la imagen en base64.');
    }

    if (strlen($decoded) > 5242880) {
        throw new RuntimeException('El tamaño del archivo excede el límite máximo de 5 MB.');
    }

    $uploadDir = __DIR__ . '/../../assets/images/profesionales/uploads';
    if (!is_dir($uploadDir)) {
        if (!@mkdir($uploadDir, 0777, true) && !is_dir($uploadDir)) {
            throw new RuntimeException('No se pudo crear el directorio de destino para la fotografía.');
        }
    }

    $uniqueId = sprintf('profesional-%s-%s.%s', date('YmdHis'), bin2hex(random_bytes(6)), $ext);
    $destination = $uploadDir . '/' . $uniqueId;

    if (file_put_contents($destination, $decoded) === false) {
        throw new RuntimeException('Error al guardar la fotografía en el servidor.');
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $realMime = $finfo->file($destination);
    $allowedMimes = ['image/jpeg', 'image/pjpeg', 'image/png', 'image/webp'];
    if (!in_array($realMime, $allowedMimes, true)) {
        @unlink($destination);
        throw new RuntimeException('Contenido de archivo no permitido.');
    }

    $altUploadDir = __DIR__ . '/../../img/profesionales/uploads';
    if (!is_dir($altUploadDir)) {
        @mkdir($altUploadDir, 0777, true);
    }
    if (is_dir($altUploadDir)) {
        @copy($destination, $altUploadDir . '/' . $uniqueId);
    }

    return 'assets/images/profesionales/uploads/' . $uniqueId;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── 1. GET: Consultar Profesionales ─────────────────────────────────
        case 'GET':
            $idProf = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_profesional']) ? (int)$_GET['id_profesional'] : null);
            $checkCitas = isset($_GET['check_citas']) && ((string)$_GET['check_citas'] === '1' || strtolower((string)$_GET['check_citas']) === 'true');

            if ($checkCitas) {
                if (!$idProf) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'ID de profesional no especificado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Validar existencia del profesional
                $stmtCheck = $db->prepare("SELECT id_profesional FROM profesionales WHERE id_profesional = :id_profesional LIMIT 1");
                $stmtCheck->execute([':id_profesional' => $idProf]);
                $profExist = $stmtCheck->fetch();

                if (!$profExist) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Profesional no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Consultar conteo de citas futuras pendientes
                $stmtCount = $db->prepare("
                    SELECT COUNT(*) AS total_citas
                    FROM citas
                    WHERE id_profesional = :id_profesional
                      AND (
                          fecha_cita > CURDATE()
                          OR (fecha_cita = CURDATE() AND hora_cita >= CURTIME())
                      )
                      AND estado IN ('Pendiente', 'Confirmada', 'Reprogramada', 'En atención')
                ");
                $stmtCount->execute([':id_profesional' => $idProf]);
                $totalCitas = (int)$stmtCount->fetchColumn();

                echo json_encode([
                    'success' => true,
                    'id_profesional' => $idProf,
                    'total_citas' => $totalCitas
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Rango de la semana actual bajo zona horaria America/Santiago (Lunes a Domingo)
            $tzChile = new DateTimeZone('America/Santiago');
            $nowChile = new DateTime('now', $tzChile);
            $inicioSemana = (clone $nowChile)->modify('monday this week')->format('Y-m-d');
            $finSemana = (clone $nowChile)->modify('sunday this week')->format('Y-m-d');

            $sql = "
                SELECT
                    p.id_profesional,
                    p.id_usuario,
                    p.especialidad,
                    p.experiencia_anos,
                    p.universidad,
                    p.foto_url,
                    p.nro_colegiatura,
                    p.nro_colegiatura AS matricula_profesional,
                    p.biografia,
                    p.estado,
                    COALESCE(p.nombre, u.nombre) AS nombre,
                    COALESCE(p.apellido, u.apellido) AS apellido,
                    CONCAT(COALESCE(p.nombre, u.nombre), ' ', COALESCE(p.apellido, u.apellido)) AS nombre_completo,
                    COALESCE(u.email, '') AS email,
                    COALESCE(u.telefono, '') AS telefono,
                    (
                        SELECT COUNT(DISTINCT c.id_cita)
                        FROM citas c
                        WHERE c.id_profesional = p.id_profesional
                          AND c.fecha_cita >= :inicio_semana
                          AND c.fecha_cita <= :fin_semana
                          AND c.estado != 'Cancelada'
                    ) AS citas_semana
                FROM profesionales p
                LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
                WHERE 1=1
            ";

            if ($idProf) {
                $sql .= " AND p.id_profesional = :id_profesional";
                $stmt = $db->prepare($sql);
                $stmt->execute([
                    ':id_profesional' => $idProf,
                    ':inicio_semana' => $inicioSemana,
                    ':fin_semana' => $finSemana
                ]);
                $prof = $stmt->fetch();

                if (!$prof) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Profesional no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $prof['citas_semana'] = (int)($prof['citas_semana'] ?? 0);
                echo json_encode(['success' => true, 'data' => $prof], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql .= " ORDER BY p.id_profesional ASC";
            $stmt = $db->prepare($sql);
            $stmt->execute([
                ':inicio_semana' => $inicioSemana,
                ':fin_semana' => $finSemana
            ]);
            $profesionales = $stmt->fetchAll();

            foreach ($profesionales as &$profItem) {
                $profItem['citas_semana'] = (int)($profItem['citas_semana'] ?? 0);
            }
            unset($profItem);

            echo json_encode([
                'success' => true,
                'message' => 'Profesionales obtenidos correctamente.',
                'data' => $profesionales
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PUT / PATCH: Actualizar Profesional ──────────────────────────
        case 'PUT':
        case 'PATCH':
            $idProf = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_profesional']) ? (int)$_GET['id_profesional'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true) ?? [];
            if (empty($data)) {
                $data = $_POST;
            }

            if (!$idProf && isset($data['id_profesional'])) {
                $idProf = (int)$data['id_profesional'];
            } elseif (!$idProf && isset($data['id'])) {
                $idProf = (int)$data['id'];
            }

            if (!$idProf) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de profesional no especificado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $fields = [];
            $params = [':id_profesional' => $idProf];

            if (isset($data['nombre'])) {
                $fields[] = "nombre = :nombre";
                $params[':nombre'] = trim((string)$data['nombre']);
            }
            if (isset($data['apellido'])) {
                $fields[] = "apellido = :apellido";
                $params[':apellido'] = trim((string)$data['apellido']);
            }
            if (isset($data['especialidad'])) {
                $fields[] = "especialidad = :especialidad";
                $params[':especialidad'] = trim((string)$data['especialidad']);
            }
            if (isset($data['experiencia_anos']) || isset($data['anos_experiencia'])) {
                $expVal = $data['experiencia_anos'] ?? $data['anos_experiencia'];
                $fields[] = "experiencia_anos = :experiencia_anos";
                $params[':experiencia_anos'] = ($expVal !== '' && $expVal !== null) ? (int)$expVal : null;
            }
            if (isset($data['universidad'])) {
                $fields[] = "universidad = :universidad";
                $params[':universidad'] = trim((string)$data['universidad']);
            }

            $uploadedFile = $_FILES['foto'] ?? $_FILES['foto_archivo'] ?? $_FILES['fotografia'] ?? $_FILES['file'] ?? null;
            if ($uploadedFile && isset($uploadedFile['error']) && $uploadedFile['error'] !== UPLOAD_ERR_NO_FILE) {
                try {
                    $fields[] = "foto_url = :foto_url";
                    $params[':foto_url'] = saveUploadedProfessionalPhoto($uploadedFile);
                } catch (RuntimeException $e) {
                    error_log('[PetLand Admin Warning - Foto Profesional]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif (isset($data['foto_url']) || isset($data['fotografia'])) {
                $rawFoto = trim((string)($data['foto_url'] ?? $data['fotografia']));
                if (strpos($rawFoto, 'data:image/') === 0) {
                    try {
                        $fields[] = "foto_url = :foto_url";
                        $params[':foto_url'] = saveBase64ProfessionalPhoto($rawFoto);
                    } catch (RuntimeException $e) {
                        error_log('[PetLand Admin Warning - Foto Profesional Base64]: ' . $e->getMessage());
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                } else {
                    $fields[] = "foto_url = :foto_url";
                    $params[':foto_url'] = $rawFoto;
                }
            }

            if (isset($data['nro_colegiatura']) || isset($data['matricula_profesional'])) {
                $colVal = trim((string)($data['nro_colegiatura'] ?? $data['matricula_profesional']));
                if (!empty($colVal)) {
                    $stmtMat = $db->prepare("SELECT id_profesional FROM profesionales WHERE nro_colegiatura = :nro_colegiatura AND id_profesional != :id_profesional");
                    $stmtMat->execute([':nro_colegiatura' => $colVal, ':id_profesional' => $idProf]);
                    if ($stmtMat->fetch()) {
                        http_response_code(409);
                        echo json_encode(['success' => false, 'message' => 'La matrícula profesional ya está registrada.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $fields[] = "nro_colegiatura = :nro_colegiatura";
                    $params[':nro_colegiatura'] = $colVal;
                } else {
                    $fields[] = "nro_colegiatura = NULL";
                }
            }
            if (isset($data['biografia']) || isset($data['descripcion'])) {
                $fields[] = "biografia = :biografia";
                $params[':biografia'] = trim((string)($data['biografia'] ?? $data['descripcion']));
            }
            if (isset($data['estado'])) {
                $fields[] = "estado = :estado";
                $params[':estado'] = trim((string)$data['estado']);
            } elseif (isset($data['activo'])) {
                $fields[] = "estado = :estado";
                $params[':estado'] = ((int)$data['activo'] === 1) ? 'activo' : 'inactivo';
            }

            if (empty($fields)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'No se enviaron campos para actualizar.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "UPDATE profesionales SET " . implode(', ', $fields) . " WHERE id_profesional = :id_profesional";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);

            echo json_encode([
                'success' => true,
                'message' => 'Profesional actualizado correctamente.',
                'data' => [
                    'id_profesional' => $idProf,
                    'campos_actualizados' => count($fields)
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. POST: Crear Nuevo Profesional ────────────────────────────────
        case 'POST':
            $data = [];
            $rawInput = file_get_contents('php://input');
            if (!empty($rawInput)) {
                $decoded = json_decode($rawInput, true);
                if (is_array($decoded)) {
                    $data = $decoded;
                }
            }
            if (empty($data)) {
                $data = $_POST;
            }

            // Procesar fotografía subida
            $fotoUrl = '';
            $uploadedFile = $_FILES['foto'] ?? $_FILES['foto_archivo'] ?? $_FILES['fotografia'] ?? $_FILES['file'] ?? null;
            if ($uploadedFile && isset($uploadedFile['error']) && $uploadedFile['error'] !== UPLOAD_ERR_NO_FILE) {
                try {
                    $fotoUrl = saveUploadedProfessionalPhoto($uploadedFile);
                } catch (RuntimeException $e) {
                    error_log('[PetLand Admin Warning - Foto Profesional]: ' . $e->getMessage());
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } elseif (!empty($data['foto_url']) || !empty($data['fotografia'])) {
                $rawFoto = trim((string)($data['foto_url'] ?? $data['fotografia'] ?? ''));
                if (strpos($rawFoto, 'data:image/') === 0) {
                    try {
                        $fotoUrl = saveBase64ProfessionalPhoto($rawFoto);
                    } catch (RuntimeException $e) {
                        error_log('[PetLand Admin Warning - Foto Profesional Base64]: ' . $e->getMessage());
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                } else {
                    $fotoUrl = $rawFoto;
                }
            }

            $idUsuario     = isset($data['id_usuario']) && !empty($data['id_usuario']) ? (int)$data['id_usuario'] : null;
            $nombre        = trim((string)($data['nombre'] ?? ''));
            $apellido      = trim((string)($data['apellido'] ?? ''));
            $especialidad  = trim((string)($data['especialidad'] ?? ''));
            $experiencia   = isset($data['experiencia_anos']) && $data['experiencia_anos'] !== '' ? (int)$data['experiencia_anos'] : (isset($data['anos_experiencia']) && $data['anos_experiencia'] !== '' ? (int)$data['anos_experiencia'] : null);
            $universidad   = trim((string)($data['universidad'] ?? ''));
            $matricula     = trim((string)($data['matricula_profesional'] ?? $data['nro_colegiatura'] ?? ''));
            $biografia     = trim((string)($data['biografia'] ?? $data['descripcion'] ?? $data['descripcion_profesional'] ?? ''));
            $estado        = trim((string)($data['estado'] ?? 'activo'));
            if (empty($estado)) $estado = 'activo';

            if (empty($especialidad)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La especialidad es obligatoria.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // ── Flujo A: Crear profesional médico propio (sin cuenta de usuario) ──
            if (!$idUsuario) {
                if (empty($nombre) || empty($apellido)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El nombre y apellido son obligatorios.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Validar si ya existe un profesional con el mismo nombre y apellido
                $stmtDup = $db->prepare("
                    SELECT p.id_profesional 
                    FROM profesionales p
                    LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
                    WHERE (LOWER(TRIM(p.nombre)) = LOWER(:n1) AND LOWER(TRIM(p.apellido)) = LOWER(:a1))
                       OR (LOWER(TRIM(u.nombre)) = LOWER(:n2) AND LOWER(TRIM(u.apellido)) = LOWER(:a2))
                    LIMIT 1
                ");
                $stmtDup->execute([
                    ':n1' => $nombre, ':a1' => $apellido,
                    ':n2' => $nombre, ':a2' => $apellido
                ]);
                $existing = $stmtDup->fetch();
                if ($existing) {
                    http_response_code(409);
                    echo json_encode(['success' => false, 'message' => 'Ya existe un profesional registrado con ese nombre y apellido.', 'id_profesional' => $existing['id_profesional']], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Validar unicidad de matrícula profesional si se envió
                if (!empty($matricula)) {
                    $stmtMatCheck = $db->prepare("SELECT id_profesional FROM profesionales WHERE nro_colegiatura = :nro_colegiatura");
                    $stmtMatCheck->execute([':nro_colegiatura' => $matricula]);
                    if ($stmtMatCheck->fetch()) {
                        http_response_code(409);
                        echo json_encode(['success' => false, 'message' => 'La matrícula profesional ya está registrada.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                } else {
                    $matricula = null;
                }

                $stmtInsert = $db->prepare("
                    INSERT INTO profesionales (id_usuario, nombre, apellido, especialidad, experiencia_anos, universidad, nro_colegiatura, biografia, foto_url, estado)
                    VALUES (NULL, :nombre, :apellido, :especialidad, :experiencia_anos, :universidad, :nro_colegiatura, :biografia, :foto_url, :estado)
                ");
                $stmtInsert->execute([
                    ':nombre'           => $nombre,
                    ':apellido'         => $apellido,
                    ':especialidad'     => $especialidad,
                    ':experiencia_anos' => $experiencia,
                    ':universidad'      => !empty($universidad) ? $universidad : null,
                    ':nro_colegiatura'  => $matricula,
                    ':biografia'        => !empty($biografia) ? $biografia : null,
                    ':foto_url'         => !empty($fotoUrl) ? $fotoUrl : null,
                    ':estado'           => $estado
                ]);

                $newProfId = (int)$db->lastInsertId();

                http_response_code(201);
                echo json_encode([
                    'success' => true,
                    'message' => 'Profesional médico registrado exitosamente.',
                    'data' => [
                        'id_profesional'   => $newProfId,
                        'id_usuario'       => null,
                        'nombre'           => $nombre,
                        'apellido'         => $apellido,
                        'nombre_completo'  => "{$nombre} {$apellido}",
                        'especialidad'     => $especialidad,
                        'experiencia_anos' => $experiencia,
                        'universidad'      => $universidad,
                        'foto_url'         => $fotoUrl,
                        'biografia'        => $biografia,
                        'estado'           => $estado
                    ]
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // ── Flujo B: Asignar usuario existente del sistema como profesional ──
            if (!empty($matricula)) {
                $stmtMatCheck = $db->prepare("SELECT id_profesional FROM profesionales WHERE nro_colegiatura = :nro_colegiatura");
                $stmtMatCheck->execute([':nro_colegiatura' => $matricula]);
                if ($stmtMatCheck->fetch()) {
                    http_response_code(409);
                    echo json_encode(['success' => false, 'message' => 'La matrícula profesional ya está registrada.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            } else {
                $matricula = null;
            }

            // 1. Obtener id_rol de 'Veterinario'
            $stmtRolVet = $db->query("SELECT id_rol FROM roles WHERE LOWER(nombre_rol) = 'veterinario' LIMIT 1");
            $idRolVet = (int)($stmtRolVet->fetchColumn() ?: 3);

            // 2. Validar que el usuario exista y obtener sus datos con el rol
            $stmtUser = $db->prepare("
                SELECT u.id_usuario, u.id_rol, r.nombre_rol, u.nombre, u.apellido, u.email, u.telefono 
                FROM usuarios u 
                INNER JOIN roles r ON u.id_rol = r.id_rol 
                WHERE u.id_usuario = :id_usuario
            ");
            $stmtUser->execute([':id_usuario' => $idUsuario]);
            $user = $stmtUser->fetch();

            if (!$user) {
                http_response_code(404);
                echo json_encode(['success' => false, 'message' => 'El usuario seleccionado no existe.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Validar que el usuario tenga rol de 'Veterinario'
            if ((int)$user['id_rol'] !== $idRolVet && strtolower((string)$user['nombre_rol']) !== 'veterinario') {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El usuario seleccionado no tiene un rol válido para ser profesional.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 4. Validar que el usuario no esté ya asignado como profesional
            $stmtCheckProf = $db->prepare("SELECT id_profesional FROM profesionales WHERE id_usuario = :id_usuario");
            $stmtCheckProf->execute([':id_usuario' => $idUsuario]);
            if ($stmtCheckProf->fetch()) {
                http_response_code(409);
                echo json_encode(['success' => false, 'message' => 'Este usuario ya está registrado como profesional.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 5. Insertar nuevo profesional en tabla profesionales
            $stmtInsertProf = $db->prepare("
                INSERT INTO profesionales (id_usuario, especialidad, experiencia_anos, universidad, nro_colegiatura, biografia, foto_url, estado)
                VALUES (:id_usuario, :especialidad, :experiencia_anos, :universidad, :nro_colegiatura, :biografia, :foto_url, :estado)
            ");
            $stmtInsertProf->execute([
                ':id_usuario'       => $idUsuario,
                ':especialidad'     => $especialidad,
                ':experiencia_anos' => $experiencia,
                ':universidad'      => !empty($universidad) ? $universidad : null,
                ':nro_colegiatura'  => $matricula,
                ':biografia'        => !empty($biografia) ? $biografia : null,
                ':foto_url'         => !empty($fotoUrl) ? $fotoUrl : null,
                ':estado'           => $estado
            ]);

            $newProfId = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Profesional médico registrado exitosamente.',
                'data' => [
                    'id_profesional'       => $newProfId,
                    'id_usuario'           => $idUsuario,
                    'nombre'               => $user['nombre'],
                    'apellido'             => $user['apellido'],
                    'nombre_completo'      => "{$user['nombre']} {$user['apellido']}",
                    'especialidad'         => $especialidad,
                    'matricula_profesional'=> $matricula,
                    'foto_url'             => $fotoUrl,
                    'estado'               => $estado
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Profesionales] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false, 
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
