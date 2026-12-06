<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Gestión de Documentos y Antecedentes de Mascotas (RF-9)
 * Permite listar, subir, visualizar y eliminar documentos e imágenes adjuntas a mascotas.
 * Control estricto de propiedad (Ownership), verificación MIME real y sanitización de archivos.
 */

// Cabeceras de seguridad y tipo de contenido
if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';
verificarCSRFToken();

// ── 1. VALIDACIÓN DE SESIÓN ACTIVA ──────────────────────────────────────────
if (!estaAutenticado()) {
    http_response_code(401);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'success'     => false,
        'autenticado' => false,
        'message'     => 'No hay una sesión activa. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$db = getDB();

// ── 2. RESOLVER IDENTIDAD DEL CLIENTE TUTOR ──────────────────────────────────
$idRol = obtenerIdRol();
$idCliente = 0;

if ($idRol === 4 || ($idRol !== 1 && $idRol !== 2 && $idRol !== 3)) {
    try {
        $stmtCli = $db->prepare("
            SELECT cl.id_cliente, u.nombre, u.apellido
            FROM clientes cl
            INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
            WHERE cl.id_usuario = :id_usuario
            LIMIT 1
        ");
        $stmtCli->execute([':id_usuario' => $idUsuario]);
        $cliente = $stmtCli->fetch();

        if (!$cliente) {
            http_response_code(403);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode([
                'success' => false,
                'message' => 'El usuario autenticado no cuenta con una ficha de cliente activa en el sistema.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
        $idCliente = (int)$cliente['id_cliente'];

    } catch (Throwable $e) {
        error_log("[PetLand Documentos Identity Error]: " . $e->getMessage());
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'success' => false,
            'message' => 'Error en el servidor al verificar la identidad del cliente.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
}

// ── CONSTANTES DE CONFIGURACIÓN Y SEGURIDAD ─────────────────────────────────
define('UPLOAD_DIR_REL', 'uploads/documentos_mascotas/');
define('UPLOAD_DIR_ABS', realpath(__DIR__ . '/../../') . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . 'documentos_mascotas' . DIRECTORY_SEPARATOR);
define('MAX_FILE_SIZE', 5 * 1024 * 1024); // 5 MB

$allowedMimeMap = [
    'pdf'  => 'application/pdf',
    'jpg'  => 'image/jpeg',
    'jpeg' => 'image/jpeg',
    'png'  => 'image/png',
    'webp' => 'image/webp'
];

$allowedMimeTypes = array_values(array_unique($allowedMimeMap));

// Asegurar existencia del directorio de uploads
if (!is_dir(UPLOAD_DIR_ABS)) {
    @mkdir(UPLOAD_DIR_ABS, 0755, true);
}

/**
 * Función auxiliar para verificar si una mascota pertenece al cliente actual
 */
function verificarPropiedadMascota(PDO $db, int $idMascota, int $idCliente): ?array {
    $stmt = $db->prepare("
        SELECT id_mascota, id_cliente, nombre, especie, raza, estado
        FROM mascotas
        WHERE id_mascota = :id_mascota AND id_cliente = :id_cliente
        LIMIT 1
    ");
    $stmt->execute([':id_mascota' => $idMascota, ':id_cliente' => $idCliente]);
    $mascota = $stmt->fetch();
    return $mascota ?: null;
}

/**
 * Formatear tamaño de archivo en bytes a formato legible (KB, MB)
 */
function formatearTamanoBytes(int $bytes): string {
    if ($bytes >= 1048576) {
        return number_format($bytes / 1048576, 1, '.', '') . ' MB';
    } elseif ($bytes >= 1024) {
        return round($bytes / 1024) . ' KB';
    }
    return $bytes . ' B';
}

$rawMethod = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$action = $_GET['action'] ?? ($_POST['action'] ?? '');
$methodOverride = $_POST['_method'] ?? '';
$httpMethod = !empty($methodOverride) ? strtoupper($methodOverride) : $rawMethod;

if ($action === 'eliminar' || $action === 'delete') {
    $httpMethod = 'DELETE';
}

// ── ENRUTAMIENTO DE MÉTODOS HTTP ─────────────────────────────────────────────
try {
    switch ($httpMethod) {

        // ════════════════════════════════════════════════════════════════════
        // ── A. GET: Listar o Descargar/Visualizar Documentos ────────────────
        // ════════════════════════════════════════════════════════════════════
        case 'GET':
            $idMascota   = isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0);
            $idDocumento = isset($_GET['id_documento']) ? (int)$_GET['id_documento'] : (isset($_GET['doc']) ? (int)$_GET['doc'] : 0);

            // ── CASO A1: Visualizar o Descargar un Archivo Específico ───────
            if ($idDocumento > 0 && ($action === 'ver' || $action === 'view' || $action === 'descargar' || $action === 'download')) {
                // Verificar que el documento pertenezca a una mascota autorizada
                if ($idRol === 1 || $idRol === 2 || $idRol === 3) {
                    $stmtDoc = $db->prepare("
                        SELECT 
                            d.id_documento,
                            d.id_mascota,
                            d.nombre_archivo,
                            d.nombre_original,
                            d.tipo_mime,
                            d.tamano,
                            d.descripcion,
                            d.ruta_archivo,
                            m.id_cliente
                        FROM documentos_mascotas d
                        INNER JOIN mascotas m ON d.id_mascota = m.id_mascota
                        WHERE d.id_documento = :id_documento
                        LIMIT 1
                    ");
                    $stmtDoc->execute([':id_documento' => $idDocumento]);
                } else {
                    $stmtDoc = $db->prepare("
                        SELECT 
                            d.id_documento,
                            d.id_mascota,
                            d.nombre_archivo,
                            d.nombre_original,
                            d.tipo_mime,
                            d.tamano,
                            d.descripcion,
                            d.ruta_archivo,
                            m.id_cliente
                        FROM documentos_mascotas d
                        INNER JOIN mascotas m ON d.id_mascota = m.id_mascota
                        WHERE d.id_documento = :id_documento AND m.id_cliente = :id_cliente
                        LIMIT 1
                    ");
                    $stmtDoc->execute([
                        ':id_documento' => $idDocumento,
                        ':id_cliente'   => $idCliente
                    ]);
                }
                $doc = $stmtDoc->fetch();

                if (!$doc) {
                    http_response_code(403);
                    header('Content-Type: application/json; charset=utf-8');
                    echo json_encode([
                        'success' => false,
                        'message' => 'No tienes permiso para acceder a este documento o el archivo no existe.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Protecciones estricta contra Path Traversal
                $rawFilename = (string)$doc['nombre_archivo'];
                $cleanFilename = basename($rawFilename);

                if ($cleanFilename === '' || $cleanFilename !== $rawFilename || str_contains($rawFilename, '..') || str_contains($rawFilename, "\0")) {
                    http_response_code(403);
                    header('Content-Type: application/json; charset=utf-8');
                    echo json_encode([
                        'success' => false,
                        'message' => 'Ruta de archivo no válida.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $baseDirReal  = realpath(UPLOAD_DIR_ABS);
                $filePath     = UPLOAD_DIR_ABS . $cleanFilename;
                $filePathReal = realpath($filePath);

                if (!$filePathReal || !$baseDirReal || !str_starts_with($filePathReal, $baseDirReal) || !file_exists($filePathReal) || !is_readable($filePathReal)) {
                    http_response_code(404);
                    header('Content-Type: application/json; charset=utf-8');
                    echo json_encode([
                        'success' => false,
                        'message' => 'El archivo físico no se encuentra en el servidor de almacenamiento.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Servir el archivo con las cabeceras seguras
                $mimeType = $doc['tipo_mime'];
                $safeName = preg_replace('/[^a-zA-Z0-9_\-\.]/', '_', $doc['nombre_original']);
                $disposition = ($action === 'descargar' || $action === 'download') ? 'attachment' : 'inline';

                // Limpiar buffers previos
                while (ob_get_level()) {
                    ob_end_clean();
                }

                header('Content-Type: ' . $mimeType);
                header('Content-Length: ' . filesize($filePathReal));
                header('Content-Disposition: ' . $disposition . '; filename="' . $safeName . '"');
                header('Cache-Control: private, max-age=3600');
                header('X-Content-Type-Options: nosniff');
                header('X-Frame-Options: SAMEORIGIN');

                readfile($filePathReal);
                exit;
            }

            // ── CASO A2: Listar Documentos de una Mascota ───────────────────
            if ($idMascota <= 0) {
                http_response_code(400);
                header('Content-Type: application/json; charset=utf-8');
                echo json_encode([
                    'success' => false,
                    'message' => 'Parámetro id_mascota requerido para listar documentos.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($idRol === 1 || $idRol === 2 || $idRol === 3) {
                $stmtMascota = $db->prepare("SELECT id_mascota, id_cliente, nombre, especie, raza, estado FROM mascotas WHERE id_mascota = :id_mascota LIMIT 1");
                $stmtMascota->execute([':id_mascota' => $idMascota]);
                $mascota = $stmtMascota->fetch();
            } else {
                $mascota = verificarPropiedadMascota($db, $idMascota, $idCliente);
            }

            if (!$mascota) {
                http_response_code(403);
                header('Content-Type: application/json; charset=utf-8');
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes permiso para acceder a los antecedentes de esta mascota.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $stmtList = $db->prepare("
                SELECT 
                    id_documento,
                    id_mascota,
                    nombre_archivo,
                    nombre_original,
                    tipo_mime,
                    tamano,
                    descripcion,
                    ruta_archivo,
                    DATE_FORMAT(fecha_subida, '%d/%m/%Y') AS fecha_formateada,
                    DATE_FORMAT(fecha_subida, '%d/%m/%Y %H:%i') AS fecha_hora_formateada,
                    fecha_subida
                FROM documentos_mascotas
                WHERE id_mascota = :id_mascota
                ORDER BY fecha_subida DESC, id_documento DESC
            ");
            $stmtList->execute([':id_mascota' => $idMascota]);
            $documentosRaw = $stmtList->fetchAll();

            $documentos = array_map(function($d) {
                $mime = strtolower((string)$d['tipo_mime']);
                $esPdf = ($mime === 'application/pdf');
                $esImagen = str_starts_with($mime, 'image/');

                $tipoCorto = 'DOC';
                if ($esPdf) $tipoCorto = 'PDF';
                elseif ($mime === 'image/jpeg') $tipoCorto = 'JPG';
                elseif ($mime === 'image/png')  $tipoCorto = 'PNG';
                elseif ($mime === 'image/webp') $tipoCorto = 'WEBP';

                return [
                    'id_documento'         => (int)$d['id_documento'],
                    'id_mascota'           => (int)$d['id_mascota'],
                    'nombre_archivo'       => (string)$d['nombre_archivo'],
                    'nombre_original'      => (string)$d['nombre_original'],
                    'tipo_mime'            => (string)$d['tipo_mime'],
                    'tipo_corto'           => $tipoCorto,
                    'es_pdf'               => $esPdf,
                    'es_imagen'            => $esImagen,
                    'tamano_bytes'         => (int)$d['tamano'],
                    'tamano_formateado'    => formatearTamanoBytes((int)$d['tamano']),
                    'descripcion'          => (string)($d['descripcion'] ?? $d['nombre_original']),
                    'fecha_formateada'     => (string)$d['fecha_formateada'],
                    'fecha_hora_formateada'=> (string)$d['fecha_hora_formateada'],
                    'url_ver'              => "backend/cliente/documentos_mascota.php?id_documento=" . (int)$d['id_documento'] . "&id_mascota=" . (int)$d['id_mascota'] . "&action=ver",
                    'url_descargar'        => "backend/cliente/documentos_mascota.php?id_documento=" . (int)$d['id_documento'] . "&id_mascota=" . (int)$d['id_mascota'] . "&action=descargar"
                ];
            }, $documentosRaw);

            header('Content-Type: application/json; charset=utf-8');
            echo json_encode([
                'success' => true,
                'data'    => $documentos,
                'total'   => count($documentos)
            ], JSON_UNESCAPED_UNICODE);
            exit;

        // ════════════════════════════════════════════════════════════════════
        // ── B. POST: Subir Nuevo Documento o Imagen ─────────────────────────
        // ════════════════════════════════════════════════════════════════════
        case 'POST':
            header('Content-Type: application/json; charset=utf-8');

            $idMascota = isset($_POST['id_mascota']) ? (int)$_POST['id_mascota'] : 0;
            $descripcion = isset($_POST['descripcion']) ? trim((string)$_POST['descripcion']) : '';

            // 1. Validar ID de mascota
            if ($idMascota <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Debe especificar el ID de la mascota.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Validar propiedad estricta de la mascota o rol de personal (Admin/Recepción/Vet)
            if ($idRol === 1 || $idRol === 2 || $idRol === 3) {
                $stmtMascotaCheck = $db->prepare("SELECT id_mascota, id_cliente, nombre FROM mascotas WHERE id_mascota = :id_mascota LIMIT 1");
                $stmtMascotaCheck->execute([':id_mascota' => $idMascota]);
                $mascota = $stmtMascotaCheck->fetch() ?: null;
            } else {
                $mascota = verificarPropiedadMascota($db, $idMascota, $idCliente);
            }

            if (!$mascota) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes permiso para acceder a esta mascota.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Validar existencia del archivo en la petición
            if (!isset($_FILES['archivo']) || !is_array($_FILES['archivo'])) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'No se recibió ningún archivo para subir.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $file = $_FILES['archivo'];

            // 4. Validar errores de subida nativos de PHP
            if ($file['error'] !== UPLOAD_ERR_OK) {
                $errMsg = match ($file['error']) {
                    UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'El archivo supera el tamaño máximo permitido.',
                    UPLOAD_ERR_PARTIAL  => 'El archivo se subió parcialmente. Inténtalo nuevamente.',
                    UPLOAD_ERR_NO_FILE  => 'No se seleccionó ningún archivo.',
                    UPLOAD_ERR_NO_TMP_DIR, UPLOAD_ERR_CANT_WRITE => 'Error temporal del servidor al escribir el archivo.',
                    default => 'Ocurrió un error inesperado al subir el archivo.'
                };
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => $errMsg
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 5. Validar tamaño máximo (5 MB)
            $fileSize = (int)$file['size'];
            if ($fileSize <= 0 || $fileSize > MAX_FILE_SIZE) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El archivo supera el tamaño máximo permitido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 6. Validar nombre y extensión del archivo
            $originalName = (string)$file['name'];
            $fileExt = strtolower(pathinfo($originalName, PATHINFO_EXTENSION));

            if (!array_key_exists($fileExt, $allowedMimeMap)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Tipo de archivo no permitido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Lista negra estricta de extensiones peligrosas
            $forbiddenExtensions = ['php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'php8', 'phps', 'pht', 'phar', 'js', 'html', 'htm', 'exe', 'bat', 'cmd', 'sh', 'bash', 'pl', 'py', 'cgi', 'asp', 'aspx', 'jsp'];
            if (in_array($fileExt, $forbiddenExtensions, true)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Tipo de archivo no permitido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar contra intentos de doble extensión (ej: archivo.php.jpg)
            $nameParts = explode('.', strtolower($originalName));
            if (count($nameParts) > 2) {
                foreach (array_slice($nameParts, 0, -1) as $part) {
                    if (in_array($part, $forbiddenExtensions, true)) {
                        http_response_code(400);
                        echo json_encode([
                            'success' => false,
                            'message' => 'Tipo de archivo no permitido.'
                        ], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                }
            }

            // 7. Validar MIME Type REAL inspeccionando el contenido binario
            $tmpPath = (string)$file['tmp_name'];
            $finfo = finfo_open(FILEINFO_MIME_TYPE);
            $realMime = $finfo ? finfo_file($finfo, $tmpPath) : mime_content_type($tmpPath);
            if ($finfo) {
                finfo_close($finfo);
            }

            $realMime = strtolower((string)$realMime);

            if (!in_array($realMime, $allowedMimeTypes, true)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Tipo de archivo no permitido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar concordancia entre extensión y MIME real
            $expectedMime = $allowedMimeMap[$fileExt];
            if ($realMime !== $expectedMime) {
                // Permitir compatibilidad cruzada jpeg/jpg
                if (!($fileExt === 'jpg' && $realMime === 'image/jpeg') && !($fileExt === 'jpeg' && $realMime === 'image/jpeg')) {
                    http_response_code(400);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Tipo de archivo no permitido.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // 8. Generar nombre interno único y seguro para almacenamiento
            $randomHex = bin2hex(random_bytes(8));
            $safeInternalName = sprintf(
                'doc_pet%d_%s_%s.%s',
                $idMascota,
                date('YmdHis'),
                $randomHex,
                $fileExt
            );

            $targetPath = UPLOAD_DIR_ABS . $safeInternalName;
            $relativeStoredPath = UPLOAD_DIR_REL . $safeInternalName;

            // 9. Mover archivo a la ubicación segura
            if (!move_uploaded_file($tmpPath, $targetPath)) {
                http_response_code(500);
                echo json_encode([
                    'success' => false,
                    'message' => 'Error al guardar el archivo en el servidor.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Asignar permisos seguros al archivo guardado
            @chmod($targetPath, 0644);

            // Sanitizar nombre original y descripción
            $cleanOriginalName = preg_replace('/[^\p{L}\p{N}\s\-_.]/u', '', $originalName);
            if (empty($cleanOriginalName)) {
                $cleanOriginalName = 'documento.' . $fileExt;
            }

            $finalDescription = !empty($descripcion) ? mb_substr($descripcion, 0, 250) : pathinfo($cleanOriginalName, PATHINFO_FILENAME);

            // 10. Registrar documento en MySQL
            $stmtInsert = $db->prepare("
                INSERT INTO documentos_mascotas (
                    id_mascota,
                    nombre_archivo,
                    nombre_original,
                    tipo_mime,
                    tamano,
                    descripcion,
                    ruta_archivo,
                    fecha_subida
                ) VALUES (
                    :id_mascota,
                    :nombre_archivo,
                    :nombre_original,
                    :tipo_mime,
                    :tamano,
                    :descripcion,
                    :ruta_archivo,
                    NOW()
                )
            ");

            $stmtInsert->execute([
                ':id_mascota'       => $idMascota,
                ':nombre_archivo'   => $safeInternalName,
                ':nombre_original'  => $cleanOriginalName,
                ':tipo_mime'        => $realMime,
                ':tamano'           => $fileSize,
                ':descripcion'      => $finalDescription,
                ':ruta_archivo'     => $relativeStoredPath
            ]);

            $idDocumento = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Documento subido correctamente.',
                'data'    => [
                    'id_documento'      => $idDocumento,
                    'id_mascota'        => $idMascota,
                    'nombre_original'   => $cleanOriginalName,
                    'descripcion'       => $finalDescription,
                    'tipo_mime'         => $realMime,
                    'tamano_bytes'      => $fileSize,
                    'tamano_formateado' => formatearTamanoBytes($fileSize),
                    'fecha_formateada'  => date('d/m/Y')
                ]
            ], JSON_UNESCAPED_UNICODE);
            exit;

        // ════════════════════════════════════════════════════════════════════
        // ── C. DELETE: Eliminar Documento Físico y Registro MySQL ───────────
        // ════════════════════════════════════════════════════════════════════
        case 'DELETE':
            header('Content-Type: application/json; charset=utf-8');

            // Obtener parámetros de entrada (soporte JSON body, POST o GET)
            $input = [];
            $rawInput = file_get_contents('php://input');
            if (!empty($rawInput)) {
                $decoded = json_decode($rawInput, true);
                if (is_array($decoded)) {
                    $input = $decoded;
                }
            }
            if (empty($input)) {
                $input = $_POST;
            }

            $idDocumento = isset($input['id_documento']) ? (int)$input['id_documento'] : (isset($_GET['id_documento']) ? (int)$_GET['id_documento'] : 0);
            $idMascota   = isset($input['id_mascota']) ? (int)$input['id_mascota'] : (isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : 0);

            if ($idDocumento <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de documento no especificado para eliminación.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 1. Validar propiedad estricta o rol de personal (Admin/Recepción/Vet)
            if ($idRol === 1 || $idRol === 2 || $idRol === 3) {
                $stmtFind = $db->prepare("
                    SELECT 
                        d.id_documento,
                        d.id_mascota,
                        d.nombre_archivo,
                        d.nombre_original,
                        d.descripcion,
                        m.id_cliente
                    FROM documentos_mascotas d
                    INNER JOIN mascotas m ON d.id_mascota = m.id_mascota
                    WHERE d.id_documento = :id_documento
                    LIMIT 1
                ");
                $stmtFind->execute([':id_documento' => $idDocumento]);
            } else {
                $stmtFind = $db->prepare("
                    SELECT 
                        d.id_documento,
                        d.id_mascota,
                        d.nombre_archivo,
                        d.nombre_original,
                        d.descripcion,
                        m.id_cliente
                    FROM documentos_mascotas d
                    INNER JOIN mascotas m ON d.id_mascota = m.id_mascota
                    WHERE d.id_documento = :id_documento AND m.id_cliente = :id_cliente
                    LIMIT 1
                ");
                $stmtFind->execute([
                    ':id_documento' => $idDocumento,
                    ':id_cliente'   => $idCliente
                ]);
            }
            $doc = $stmtFind->fetch();

            if (!$doc) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'No tienes permiso para acceder a esta mascota o el documento no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Eliminar registro en base de datos MySQL
            $stmtDel = $db->prepare("DELETE FROM documentos_mascotas WHERE id_documento = :id_documento LIMIT 1");
            $stmtDel->execute([':id_documento' => $idDocumento]);

            // 3. Eliminar archivo físico en disco
            $filePath = UPLOAD_DIR_ABS . basename($doc['nombre_archivo']);
            if (file_exists($filePath) && is_file($filePath)) {
                @unlink($filePath);
            }

            http_response_code(200);
            echo json_encode([
                'success' => true,
                'message' => 'Documento eliminado correctamente.',
                'data'    => [
                    'id_documento' => $idDocumento,
                    'id_mascota'   => (int)$doc['id_mascota']
                ]
            ], JSON_UNESCAPED_UNICODE);
            exit;

        default:
            http_response_code(405);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode([
                'success' => false,
                'message' => 'Método HTTP no permitido.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
    }

} catch (Throwable $e) {
    error_log("[PetLand Documentos Error]: " . $e->getMessage());
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'success' => false,
        'message' => 'Error en el servidor al procesar los documentos de la mascota.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
