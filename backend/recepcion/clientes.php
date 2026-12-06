<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Gestión Integral de Clientes / Tutores
 * Endpoints: GET (Listado con mascotas/Detalle), POST (Crear cliente), PUT (Editar cliente)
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
require_once __DIR__ . '/../utils/rut.php';
require_once __DIR__ . '/../utils/password_helper.php';

// Polyfills de compatibilidad para entornos donde la extensión mbstring no esté cargada
if (!function_exists('mb_strlen')) {
    function mb_strlen(?string $string, ?string $encoding = null): int {
        return ($string === null || $string === '') ? 0 : strlen($string);
    }
}
if (!function_exists('mb_substr')) {
    function mb_substr(?string $string, int $start, ?int $length = null, ?string $encoding = null): string {
        if ($string === null || $string === '') return '';
        return $length !== null ? substr($string, $start, $length) : substr($string, $start);
    }
}
if (!function_exists('mb_strtolower')) {
    function mb_strtolower(?string $string, ?string $encoding = null): string {
        return ($string === null || $string === '') ? '' : strtolower($string);
    }
}

// Helper de minimización y privacidad de correo para auditoría (Fase 5.17.13.4.1)
if (!function_exists('enmascararEmail')) {
    function enmascararEmail(string $email): string {
        $email = trim($email);
        $parts = explode('@', $email, 2);
        if (count($parts) !== 2) {
            return '***@***';
        }
        $local = $parts[0];
        $domain = $parts[1];
        $localLen = mb_strlen($local);
        if ($localLen <= 2) {
            $maskedLocal = mb_substr($local, 0, 1) . '***';
        } else {
            $maskedLocal = mb_substr($local, 0, 3) . '***';
        }
        return $maskedLocal . '@' . $domain;
    }
}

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

$idUsuarioSesion = (int)($_SESSION['usuario_id'] ?? 0);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── GET: Listar o Consultar Cliente ──────────────────────────────────
        case 'GET':
            $idCliente = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $search    = isset($_GET['search']) ? trim((string)$_GET['search']) : '';
            $estado    = isset($_GET['estado']) ? trim((string)$_GET['estado']) : '';

            // Detalle de un cliente específico con sus mascotas
            if ($idCliente > 0) {
                $stmt = $db->prepare("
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
                        u.nombre,
                        u.apellido,
                        CONCAT(u.nombre, ' ', u.apellido) AS nombre_completo,
                        u.rut,
                        u.email,
                        u.telefono,
                        u.estado AS estado_usuario,
                        u.fecha_registro
                    FROM clientes cl
                    INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                    WHERE cl.id_cliente = :id
                    LIMIT 1
                ");
                $stmt->execute([':id' => $idCliente]);
                $cliente = $stmt->fetch();

                if (!$cliente) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Cliente no encontrado.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Obtener mascotas pertenecientes a este cliente
                $stmtMascotas = $db->prepare("
                    SELECT 
                        id_mascota,
                        id_cliente,
                        nombre,
                        especie,
                        raza,
                        sexo,
                        fecha_nacimiento,
                        peso_kg,
                        color,
                        microchip,
                        alergias_notas,
                        foto_url,
                        estado
                    FROM mascotas
                    WHERE id_cliente = :id_cliente
                    ORDER BY id_mascota ASC
                ");
                $stmtMascotas->execute([':id_cliente' => $idCliente]);
                $cliente['mascotas'] = $stmtMascotas->fetchAll();

                echo json_encode([
                    'success' => true,
                    'data'    => $cliente
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Listado de clientes con conteo de mascotas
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
                    u.nombre,
                    u.apellido,
                    CONCAT(u.nombre, ' ', u.apellido) AS nombre_completo,
                    u.rut,
                    u.email,
                    u.telefono,
                    u.estado AS estado_usuario,
                    u.fecha_registro,
                    COUNT(m.id_mascota) AS total_mascotas,
                    GROUP_CONCAT(CONCAT(m.nombre, ' (', m.especie, ')') SEPARATOR ', ') AS lista_mascotas
                FROM clientes cl
                INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                LEFT JOIN mascotas m ON cl.id_cliente = m.id_cliente
                WHERE 1=1
            ";
            $params = [];

            if (!empty($search)) {
                $sql .= " AND (
                    u.nombre LIKE :s1 
                    OR u.apellido LIKE :s2 
                    OR CONCAT(u.nombre, ' ', u.apellido) LIKE :s3
                    OR u.rut LIKE :s4 
                    OR u.email LIKE :s5 
                    OR u.telefono LIKE :s6
                )";
                $params[':s1'] = "%{$search}%";
                $params[':s2'] = "%{$search}%";
                $params[':s3'] = "%{$search}%";
                $params[':s4'] = "%{$search}%";
                $params[':s5'] = "%{$search}%";
                $params[':s6'] = "%{$search}%";
            }

            if (!empty($estado) && $estado !== 'all') {
                if ($estado === 'activo') {
                    $sql .= " AND u.estado = 'activo'";
                } elseif ($estado === 'inactivo') {
                    $sql .= " AND u.estado != 'activo'";
                }
            }

            $sql .= " GROUP BY cl.id_cliente, cl.id_usuario, cl.region, cl.comuna, cl.calle, cl.numero, cl.depto_block, cl.direccion, cl.notas, u.nombre, u.apellido, u.rut, u.email, u.telefono, u.estado, u.fecha_registro";
            $sql .= " ORDER BY cl.id_cliente DESC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $clientes = $stmt->fetchAll();

            echo json_encode([
                'success' => true,
                'total'   => count($clientes),
                'data'    => $clientes
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── POST: Crear Nuevo Cliente ─────────────────────────────────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            $nombre     = trim((string)($data['nombre'] ?? ''));
            $apellido   = trim((string)($data['apellido'] ?? ''));
            $rut        = trim((string)($data['rut'] ?? ''));
            $email      = trim((string)($data['email'] ?? $data['correo'] ?? ''));
            $telefono   = trim((string)($data['telefono'] ?? ''));
            $region     = trim((string)($data['region'] ?? ''));
            $comuna     = trim((string)($data['comuna'] ?? ''));
            $calle      = trim((string)($data['calle'] ?? ''));
            $numero     = trim((string)($data['numero'] ?? ''));
            $deptoBlock = trim((string)($data['depto_block'] ?? $data['depto'] ?? ''));
            $direccion  = trim((string)($data['direccion'] ?? ''));
            $notas      = trim((string)($data['notas'] ?? ''));

            if (empty($nombre) || empty($apellido) || empty($email) || empty($telefono) || empty($rut)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Nombre, apellido, RUT, correo y teléfono son obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validaciones defensivas de longitud (POST)
            if (mb_strlen($nombre, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($apellido, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El apellido no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($telefono, 'UTF-8') > 25) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El teléfono no puede exceder los 25 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($email, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El correo electrónico no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($calle !== '' && mb_strlen($calle, 'UTF-8') > 150) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La calle no puede exceder los 150 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($numero !== '' && mb_strlen($numero, 'UTF-8') > 20) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El número no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($deptoBlock !== '' && mb_strlen($deptoBlock, 'UTF-8') > 50) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El departamento/block no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($region !== '' && mb_strlen($region, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La región no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if ($comuna !== '' && mb_strlen($comuna, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La comuna no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar RUT matemáticamente mediante Módulo 11 (AUD-07)
            if (!validarRutChileno($rut)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El RUT ingresado no es válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $rutLimpio      = limpiarRutChileno($rut);
            $rutFormateado  = formatearRutChileno($rut);

            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El formato del correo electrónico es inválido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Componer dirección consolidada para retrocompatibilidad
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
            if ($region === '' && ($calle !== '' || $comuna !== '')) {
                $region = 'Región Metropolitana de Santiago';
            }

            // Validar unicidad de email
            $stmtEmail = $db->prepare("SELECT id_usuario FROM usuarios WHERE email = :email LIMIT 1");
            $stmtEmail->execute([':email' => $email]);
            if ($stmtEmail->fetchColumn()) {
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'Ya existe un usuario registrado con ese correo electrónico.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar unicidad de RUT de forma insensible a puntos y guiones (AUD-07)
            $stmtRut = $db->prepare("
                SELECT id_usuario FROM usuarios 
                WHERE (REPLACE(REPLACE(rut, '.', ''), '-', '') = :clean 
                   OR rut = :format 
                   OR rut = :raw)
                LIMIT 1
            ");
            $stmtRut->execute([
                ':clean'  => $rutLimpio,
                ':format' => $rutFormateado,
                ':raw'    => $rut
            ]);
            if ($stmtRut->fetchColumn()) {
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'Ya existe un usuario registrado con ese RUT.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $db->beginTransaction();

            // 1. Insertar en tabla usuarios (Rol 4 = Cliente) con RUT canónico
            // Asignar contraseña temporal criptográficamente segura e impredecible (CSPRNG) con hash Argon2id (Fase 5.17.13.5.1)
            // Erradica la contraseña compartida fija. El cliente establece su contraseña personal
            // mediante el flujo oficial de restablecimiento/activación de credenciales.
            $passwordHash = hashPasswordSeguro(generarPasswordProvisoriaSegura());
            $stmtUser = $db->prepare("
                INSERT INTO usuarios (
                    id_rol, nombre, apellido, rut, email, telefono, password_hash, estado, fecha_registro
                ) VALUES (
                    4, :nombre, :apellido, :rut, :email, :telefono, :pass, 'activo', NOW()
                )
            ");
            $stmtUser->execute([
                ':nombre'   => $nombre,
                ':apellido' => $apellido,
                ':rut'      => $rutFormateado,
                ':email'    => $email,
                ':telefono' => $telefono,
                ':pass'     => $passwordHash
            ]);
            $nuevoIdUsuario = (int)$db->lastInsertId();

            // 2. Insertar en tabla clientes
            $stmtCli = $db->prepare("
                INSERT INTO clientes (
                    id_usuario, region, comuna, calle, numero, depto_block, direccion, notas, fecha_creacion
                ) VALUES (
                    :id_usuario, :region, :comuna, :calle, :numero, :depto_block, :direccion, :notas, NOW()
                )
            ");
            $stmtCli->execute([
                ':id_usuario'  => $nuevoIdUsuario,
                ':region'      => $region !== '' ? $region : null,
                ':comuna'      => $comuna,
                ':calle'       => $calle !== '' ? $calle : null,
                ':numero'      => $numero !== '' ? $numero : null,
                ':depto_block' => $deptoBlock !== '' ? $deptoBlock : null,
                ':direccion'   => $direccion !== '' ? $direccion : null,
                ':notas'       => $notas !== '' ? $notas : null
            ]);
            $nuevoIdCliente = (int)$db->lastInsertId();

            $db->commit();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Cliente registrado exitosamente.',
                'data' => [
                    'id_cliente'      => $nuevoIdCliente,
                    'id_usuario'      => $nuevoIdUsuario,
                    'nombre_completo' => "$nombre $apellido",
                    'rut'             => $rutFormateado,
                    'email'           => $email,
                    'telefono'        => $telefono
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── PUT: Editar Cliente ───────────────────────────────────────────────
        case 'PUT':
            $idCliente = isset($_GET['id']) ? (int)$_GET['id'] : 0;
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                $data = $_POST;
            }

            if ($idCliente <= 0 && isset($data['id_cliente'])) {
                $idCliente = (int)$data['id_cliente'];
            }

            if ($idCliente <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de cliente no especificado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Buscar cliente y usuario asociado junto con correo actual registrado
            $stmtFind = $db->prepare("
                SELECT c.id_cliente, c.id_usuario, u.email as email_actual, u.nombre, u.apellido, u.rut as rut_actual, u.telefono as telefono_actual
                FROM clientes c
                INNER JOIN usuarios u ON c.id_usuario = u.id_usuario
                WHERE c.id_cliente = :id
                LIMIT 1
            ");
            $stmtFind->execute([':id' => $idCliente]);
            $clienteRow = $stmtFind->fetch();

            if (!$clienteRow) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'Cliente no encontrado.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $idUsuario = (int)$clienteRow['id_usuario'];

            $nombre    = trim((string)($data['nombre'] ?? ''));
            $apellido  = trim((string)($data['apellido'] ?? ''));
            $rut       = trim((string)($data['rut'] ?? ''));
            $email     = trim((string)($data['email'] ?? $data['correo'] ?? ''));
            $telefono  = trim((string)($data['telefono'] ?? ''));

            if (empty($nombre) || empty($apellido) || empty($email) || empty($telefono) || empty($rut)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Nombre, apellido, RUT, correo y teléfono son obligatorios.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Normalización y detección de cambio efectivo de correo electrónico
            $emailActualNorm = mb_strtolower(trim((string)($clienteRow['email_actual'] ?? '')));
            $emailNuevoNorm  = mb_strtolower($email);
            $cambioEmail     = ($emailActualNorm !== $emailNuevoNorm);

            // CONTROL DE AUTORIZACIÓN: Solo Administrador (id_rol = 1) puede alterar el correo del cliente
            if ($cambioEmail && $idRol !== 1) {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'La modificación del correo electrónico del cliente requiere autorización y privilegios de Administrador.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validaciones defensivas de longitud (PUT)
            if (mb_strlen($nombre, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El nombre no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($apellido, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El apellido no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($telefono, 'UTF-8') > 25) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El teléfono no puede exceder los 25 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($email, 'UTF-8') > 100) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El correo electrónico no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El formato del correo electrónico es inválido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar RUT matemáticamente mediante Módulo 11 (AUD-07)
            if (!validarRutChileno($rut)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El RUT ingresado no es válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $rutLimpio     = limpiarRutChileno($rut);
            $rutFormateado = formatearRutChileno($rut);

            // Validar unicidad de email excluyendo al usuario actual
            $stmtEmail = $db->prepare("SELECT id_usuario FROM usuarios WHERE email = :email AND id_usuario != :id_usuario LIMIT 1");
            $stmtEmail->execute([':email' => $email, ':id_usuario' => $idUsuario]);
            if ($stmtEmail->fetchColumn()) {
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'El correo electrónico ya está registrado por otro usuario.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar unicidad de RUT excluyendo al usuario actual (insensible a formato) (AUD-07)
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
                ':raw'        => $rut,
                ':id_usuario' => $idUsuario
            ]);
            if ($stmtRut->fetchColumn()) {
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'El RUT ya está registrado por otro usuario.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $db->beginTransaction();

            // 1. Actualizar tabla usuarios con RUT canónico
            $stmtUpUser = $db->prepare("
                UPDATE usuarios 
                SET nombre = :nombre, apellido = :apellido, rut = :rut, email = :email, telefono = :telefono 
                WHERE id_usuario = :id_usuario
            ");
            $stmtUpUser->execute([
                ':nombre'     => $nombre,
                ':apellido'   => $apellido,
                ':rut'        => $rutFormateado,
                ':email'      => $email,
                ':telefono'   => $telefono,
                ':id_usuario' => $idUsuario
            ]);

            // 2. Actualizar tabla clientes preservando campos no enviados
            $cliFields = [];
            $cliParams = [':id_cliente' => $idCliente];

            $calleParam  = null;
            $numeroParam = null;
            $deptoParam  = null;

            if (array_key_exists('region', $data)) {
                $regionVal = trim((string)$data['region']);
                if ($regionVal !== '') {
                    if (mb_strlen($regionVal, 'UTF-8') > 100) {
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'La región no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $cliFields[] = 'region = :region';
                    $cliParams[':region'] = $regionVal;
                }
            }

            if (array_key_exists('comuna', $data)) {
                $comunaVal = trim((string)$data['comuna']);
                if ($comunaVal !== '') {
                    if (mb_strlen($comunaVal, 'UTF-8') > 100) {
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'La comuna no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $cliFields[] = 'comuna = :comuna';
                    $cliParams[':comuna'] = $comunaVal;
                }
            }

            if (array_key_exists('calle', $data)) {
                $calleVal = trim((string)$data['calle']);
                if ($calleVal !== '') {
                    if (mb_strlen($calleVal, 'UTF-8') > 150) {
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'La calle no puede exceder los 150 caracteres.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $cliFields[] = 'calle = :calle';
                    $cliParams[':calle'] = $calleVal;
                    $calleParam = $calleVal;
                }
            }

            if (array_key_exists('numero', $data)) {
                $numeroVal = trim((string)$data['numero']);
                if ($numeroVal !== '') {
                    if (mb_strlen($numeroVal, 'UTF-8') > 20) {
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'El número no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $cliFields[] = 'numero = :numero';
                    $cliParams[':numero'] = $numeroVal;
                    $numeroParam = $numeroVal;
                }
            }

            $hasDeptoKey = array_key_exists('depto_block', $data) || array_key_exists('depto', $data);
            if ($hasDeptoKey) {
                $deptoVal = trim((string)($data['depto_block'] ?? $data['depto']));
                if (mb_strlen($deptoVal, 'UTF-8') > 50) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El departamento/block no puede exceder los 50 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $cliFields[] = 'depto_block = :depto_block';
                $cliParams[':depto_block'] = $deptoVal !== '' ? $deptoVal : null;
                $deptoParam = $deptoVal;
            }

            if (array_key_exists('direccion', $data)) {
                $dirVal = trim((string)$data['direccion']);
                if ($dirVal !== '') {
                    if (mb_strlen($dirVal, 'UTF-8') > 200) {
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'La dirección no puede exceder los 200 caracteres.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $cliFields[] = 'direccion = :dir';
                    $cliParams[':dir'] = $dirVal;
                } elseif ($calleParam !== null || $numeroParam !== null) {
                    $composed = trim(implode(' ', array_filter([$calleParam ?? '', $numeroParam ?? ''])));
                    if (!empty($deptoParam)) {
                        $composed .= ($composed !== '' ? ', ' : '') . $deptoParam;
                    }
                    if ($composed !== '') {
                        $cliFields[] = 'direccion = :dir';
                        $cliParams[':dir'] = mb_substr($composed, 0, 200, 'UTF-8');
                    }
                }
            } elseif ($calleParam !== null || $numeroParam !== null) {
                // Si no se envió dirección explícita pero sí calle o número, sincronizar direccion
                $cVal = $calleParam ?? (string)($clienteRow['calle'] ?? '');
                $nVal = $numeroParam ?? (string)($clienteRow['numero'] ?? '');
                $dVal = $deptoParam !== null ? $deptoParam : (string)($clienteRow['depto_block'] ?? '');
                $composed = trim(implode(' ', array_filter([$cVal, $nVal])));
                if ($dVal !== '') {
                    $composed .= ($composed !== '' ? ', ' : '') . $dVal;
                }
                if ($composed !== '') {
                    $cliFields[] = 'direccion = :dir';
                    $cliParams[':dir'] = mb_substr($composed, 0, 200, 'UTF-8');
                }
            }

            if (array_key_exists('notas', $data)) {
                $notasVal = trim((string)$data['notas']);
                $cliFields[] = 'notas = :notas';
                $cliParams[':notas'] = $notasVal !== '' ? $notasVal : null;
            }

            if (!empty($cliFields)) {
                $stmtUpCli = $db->prepare("UPDATE clientes SET " . implode(', ', $cliFields) . " WHERE id_cliente = :id_cliente");
                $stmtUpCli->execute($cliParams);
            }

            // 3. Registro atómico en auditoria_identidad con firma HMAC-SHA-256 (Fase 5.18.8)
            $correlacionId = null;
            if ($cambioEmail) {
                require_once dirname(__DIR__) . '/utils/AuditHmacHelper.php';

                $correlacionId = bin2hex(random_bytes(16));
                $ipOrigen = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
                if ($ipOrigen === '::1' || $ipOrigen === '') {
                    $ipOrigen = '127.0.0.1';
                }
                $userAgent = mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? 'Desconocido'), 0, 255);
                $emailAntMasked = enmascararEmail($clienteRow['email_actual']);
                $emailNueMasked = enmascararEmail($email);
                $refDoc = trim((string)($data['referencia_doc_fisico'] ?? $data['acta_fisica'] ?? 'PL-ACTA-PRESENCIAL-RECUPERACION'));
                if ($refDoc === '') {
                    $refDoc = 'PL-ACTA-PRESENCIAL-RECUPERACION';
                }
                $motivoCambio = trim((string)($data['motivo'] ?? 'Actualización asistida de correo electrónico de tutor'));
                if ($motivoCambio === '') {
                    $motivoCambio = 'Actualización asistida de correo electrónico de tutor';
                }

                // Carga de configuración de claves HMAC desde entorno
                $activeKeyVersion = getenv('PETLAND_AUDIT_ACTIVE_KEY_VERSION') ?: ($_ENV['PETLAND_AUDIT_ACTIVE_KEY_VERSION'] ?? 'v1');
                $rawHmacKeys = getenv('PETLAND_AUDIT_HMAC_KEY') ?: ($_ENV['PETLAND_AUDIT_HMAC_KEY'] ?? '');
                $keyStore = [];
                if (!empty($rawHmacKeys)) {
                    $pairs = explode(',', $rawHmacKeys);
                    foreach ($pairs as $p) {
                        $parts = explode(':', trim($p), 2);
                        if (count($parts) === 2) {
                            $keyStore[trim($parts[0])] = trim($parts[1]);
                        }
                    }
                }
                if (empty($keyStore) || !isset($keyStore[$activeKeyVersion])) {
                    throw new RuntimeException("Clave secreta HMAC para versión '$activeKeyVersion' no configurada en el entorno. Transacción abortada para preservar la integridad.");
                }

                $eventData = [
                    'correlacion_id'             => $correlacionId,
                    'tipo_evento'                => 'CAMBIO_EMAIL_ASISTIDO',
                    'id_usuario_afectado'        => $idUsuario,
                    'id_cliente_afectado'        => $idCliente,
                    'id_actor_ejecutor'          => $idUsuarioSesion,
                    'id_actor_solicitante'       => null,
                    'ip_origen'                  => $ipOrigen,
                    'user_agent'                 => $userAgent,
                    'email_anterior_enmascarado' => $emailAntMasked,
                    'email_anterior_hash'        => null,
                    'email_nuevo_enmascarado'    => $emailNueMasked,
                    'email_nuevo_hash'           => null,
                    'referencia_doc_fisico'      => $refDoc,
                    'motivo'                     => $motivoCambio,
                    'resultado'                  => 'EXITOSO',
                    'detalle_error'              => null,
                    'fecha_creacion'             => gmdate('Y-m-d H:i:s')
                ];

                // Delegación atómica al orquestador criptográfico HMAC (dentro de la misma transacción)
                \PetLand\Audit\AuditHmacHelper::appendEvent($db, $eventData, $activeKeyVersion, $keyStore);
            }

            $db->commit();

            echo json_encode([
                'success' => true,
                'message' => 'Cliente actualizado correctamente en MySQL.',
                'data' => [
                    'id_cliente'      => $idCliente,
                    'nombre_completo' => "$nombre $apellido",
                    'rut'             => $rutFormateado,
                    'email'           => $email,
                    'telefono'        => $telefono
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
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Recepción Error - Clientes] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
