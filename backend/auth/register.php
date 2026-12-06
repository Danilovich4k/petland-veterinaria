<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint Oficial de Registro Real de Tutores / Clientes
 * Valida datos con Módulo 11 (RUT), verifica unicidad estricta de email y RUT,
 * realiza inserción transaccional atómica en `usuarios` y `clientes`,
 * inicializa la sesión limpia del usuario registrado y retorna JSON con redirección a panel-cliente.html.
 */

header('Content-Type: application/json; charset=utf-8');

// 1. Validar método HTTP (Solo POST permitido)
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => 'Método no permitido. Solo se aceptan peticiones POST.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/session.php';
require_once __DIR__ . '/../utils/password_helper.php';
require_once __DIR__ . '/../utils/rate_limit_helper.php';

// 1.5. Rate Limiting Estricto para Creación de Cuentas (Fail-Closed, HTTP 429 con Retry-After)
// Política: Máximo 5 registros por IP cada 60 minutos (3600 segundos)
$windowSeconds    = 3600;
$maxRegisterIp    = 5;

$rawIp = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
$ipAddress = filter_var($rawIp, FILTER_VALIDATE_IP) ? $rawIp : '127.0.0.1';
if ($ipAddress === '::1') {
    $ipAddress = '127.0.0.1';
}

$ipKey = 'register_ip_' . $ipAddress;
$currentIpCount = 0;

$ipAllowed = verificarEIncrementarRateLimitAtomico($ipKey, $maxRegisterIp, $windowSeconds, $currentIpCount);

if (!$ipAllowed) {
    header('Retry-After: ' . $windowSeconds);
    http_response_code(429);
    echo json_encode([
        'success'     => false,
        'message'     => 'Demasiadas solicitudes de registro desde esta dirección IP. Por favor intenta más tarde.',
        'retry_after' => $windowSeconds
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Obtener datos recibidos (Soporta JSON crudo y FormData)
$rawInput = file_get_contents('php://input');
$inputData = json_decode($rawInput, true);

if (!is_array($inputData)) {
    $inputData = $_POST;
}

$nombre    = isset($inputData['nombre']) ? trim((string)$inputData['nombre']) : '';
$apellido  = isset($inputData['apellido']) ? trim((string)$inputData['apellido']) : '';
$rutRaw    = isset($inputData['rut']) ? trim((string)$inputData['rut']) : '';
$telefono  = isset($inputData['telefono']) ? trim((string)$inputData['telefono']) : '';
$email     = isset($inputData['email']) ? trim((string)$inputData['email']) : '';
$password  = isset($inputData['password']) ? (string)$inputData['password'] : '';
$confirm   = isset($inputData['confirm']) ? (string)$inputData['confirm'] : (isset($inputData['confirm-password']) ? (string)$inputData['confirm-password'] : '');

// 3. Validación de campos obligatorios
if (empty($nombre) || empty($apellido) || empty($rutRaw) || empty($telefono) || empty($email) || empty($password)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Por favor completa todos los campos obligatorios del formulario.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 4. Validación de Correo Electrónico
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El formato del correo electrónico ingresado no es válido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 5. Validación de Política Oficial de Contraseñas (8-128 chars, Mayúscula, Minúscula, Número y Carácter Especial)
if ($password !== $confirm) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Las contraseñas ingresadas no coinciden.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$passError = validarPoliticaPassword($password);
if ($passError !== null) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => $passError
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 6. Funciones de Validación y Normalización de RUT Chileno (Módulo 11)
require_once __DIR__ . '/../utils/rut.php';

if (!validarRutChileno($rutRaw)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'El RUT ingresado no es válido.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$rutFormateado = formatearRutChileno($rutRaw);
$rutLimpio = strtoupper(preg_replace('/[^0-9K]/i', '', $rutRaw));

$db = getDB();

try {
    // 7. Verificar duplicados de Correo Electrónico (Rechaza si ya existe)
    $stmtCheckEmail = $db->prepare("SELECT id_usuario FROM usuarios WHERE LOWER(email) = LOWER(:email) LIMIT 1");
    $stmtCheckEmail->execute([':email' => $email]);
    if ($stmtCheckEmail->fetch()) {
        http_response_code(409);
        echo json_encode([
            'success' => false,
            'message' => 'Este correo ya está registrado. Inicia sesión con tu cuenta.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 8. Verificar duplicados de RUT (comparando limpio y formateado con o sin puntos)
    $stmtCheckRut = $db->prepare("
        SELECT id_usuario FROM usuarios 
        WHERE REPLACE(REPLACE(rut, '.', ''), '-', '') = :rut_clean 
           OR rut = :rut_format 
           OR rut = :rut_raw
        LIMIT 1
    ");
    $stmtCheckRut->execute([
        ':rut_clean'  => $rutLimpio,
        ':rut_format' => $rutFormateado,
        ':rut_raw'    => $rutRaw
    ]);
    if ($stmtCheckRut->fetch()) {
        http_response_code(409);
        echo json_encode([
            'success' => false,
            'message' => 'El RUT ingresado ya está registrado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 9. Rol fijo oficial: 4 (Cliente / Tutor)
    $idRolCliente = 4;
    $nombreRol = 'Cliente';

    // 10. Generar Hash Seguro de Contraseña mediante Argon2id centralizado (Fase 5.17.13.5.1)
    $passwordHash = hashPasswordSeguro($password);

    // 11. Iniciar Transacción Atómica en MySQL
    $db->beginTransaction();

    // 12. Insertar SIEMPRE un NUEVO registro en tabla `usuarios`
    $stmtInsertUser = $db->prepare("
        INSERT INTO usuarios (
            id_rol,
            nombre,
            apellido,
            rut,
            email,
            telefono,
            password_hash,
            estado,
            fecha_registro,
            ultimo_acceso
        ) VALUES (
            :id_rol,
            :nombre,
            :apellido,
            :rut,
            :email,
            :telefono,
            :password_hash,
            'activo',
            NOW(),
            NOW()
        )
    ");

    $stmtInsertUser->execute([
        ':id_rol'        => $idRolCliente,
        ':nombre'        => $nombre,
        ':apellido'      => $apellido,
        ':rut'           => $rutFormateado,
        ':email'         => $email,
        ':telefono'      => $telefono,
        ':password_hash' => $passwordHash
    ]);

    // 13. Obtener el id_usuario REAL recién generado
    $idUsuarioGenerado = (int)$db->lastInsertId();

    if ($idUsuarioGenerado <= 0) {
        throw new RuntimeException('No fue posible generar el ID de usuario.');
    }

    // 14. Insertar inmediatamente el registro correspondiente en tabla `clientes`
    $stmtInsertCliente = $db->prepare("
        INSERT INTO clientes (
            id_usuario,
            direccion,
            comuna,
            notas,
            fecha_creacion
        ) VALUES (
            :id_usuario,
            '',
            'Puente Alto',
            'Registro web oficial de tutor',
            NOW()
        )
    ");

    $stmtInsertCliente->execute([
        ':id_usuario' => $idUsuarioGenerado
    ]);

    $idClienteGenerado = (int)$db->lastInsertId();

    // 15. Confirmar Transacción (COMMIT)
    $db->commit();

    // 16. Verificación posterior al commit: Comprobar existencia real mediante SELECT
    $stmtVerifUser = $db->prepare("SELECT id_usuario, id_rol, nombre, apellido, rut, email, fecha_registro FROM usuarios WHERE id_usuario = :id");
    $stmtVerifUser->execute([':id' => $idUsuarioGenerado]);
    $verifUser = $stmtVerifUser->fetch();

    $stmtVerifCli = $db->prepare("SELECT id_cliente, id_usuario, fecha_creacion FROM clientes WHERE id_cliente = :id");
    $stmtVerifCli->execute([':id' => $idClienteGenerado]);
    $verifCli = $stmtVerifCli->fetch();

    $stmtDbInfo = $db->query("SELECT DATABASE() AS db_name, @@hostname AS db_host, @@port AS db_port");
    $dbInfo = $stmtDbInfo->fetch();

    // Logging seguro sin contraseñas ni hashes
    error_log(sprintf(
        "[PetLand Registro OK] Base: %s | Host: %s | Puerto: %s | id_usuario: %d | id_cliente: %d | Verif Usuario: %s | Verif Cliente: %s",
        $dbInfo['db_name'] ?? 'desconocida',
        $dbInfo['db_host'] ?? 'desconocido',
        $dbInfo['db_port'] ?? 'desconocido',
        $idUsuarioGenerado,
        $idClienteGenerado,
        $verifUser ? 'EXISTE_EN_MYSQL' : 'NO_ENCONTRADO',
        $verifCli ? 'EXISTE_EN_MYSQL' : 'NO_ENCONTRADO'
    ));

    // 17. Iniciar Sesión Automática Limpia para el Usuario Registrado
    $_SESSION = [];
    session_regenerate_id(true);

    $_SESSION['usuario_id']    = $idUsuarioGenerado;
    $_SESSION['cliente_id']    = $idClienteGenerado;
    $_SESSION['nombre']        = $nombre;
    $_SESSION['apellido']      = $apellido;
    $_SESSION['email']         = $email;
    $_SESSION['id_rol']        = $idRolCliente;
    $_SESSION['rol']           = $nombreRol;
    $_SESSION['last_activity'] = time();

    // 18. Respuesta Exitosa en formato JSON con metadatos de confirmación
    http_response_code(201);
    echo json_encode([
        'success'  => true,
        'message'  => 'Cuenta creada correctamente.',
        'redirect' => 'panel-cliente.html',
        'usuario'  => [
            'id_usuario' => $idUsuarioGenerado,
            'id_cliente' => $idClienteGenerado,
            'nombre'     => "{$nombre} {$apellido}",
            'email'      => $email,
            'rol'        => $nombreRol,
            'id_rol'     => $idRolCliente
        ]
    ], JSON_UNESCAPED_UNICODE);
    exit;

} catch (Throwable $e) {
    if ($db->inTransaction()) {
        $db->rollBack();
    }
    error_log("[PetLand Registro DB Error]: " . $e->getMessage());

    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'No fue posible crear la cuenta. Inténtalo nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
