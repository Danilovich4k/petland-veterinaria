<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Usuarios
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
require_once __DIR__ . '/../utils/rut.php';
require_once __DIR__ . '/../utils/url_helper.php';
require_once __DIR__ . '/../utils/password_helper.php';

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

$rolMap = [
    'administrador' => 1,
    'recepcionista' => 2,
    'veterinario'   => 3,
    'cliente'       => 4
];

try {
    switch ($method) {
        // ── 1. GET: Consultar Usuarios ──────────────────────────────────────
        case 'GET':
            $idUsuario = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_usuario']) ? (int)$_GET['id_usuario'] : null);
            $search = isset($_GET['search']) ? trim((string)$_GET['search']) : '';

            $sql = "
                SELECT
                    u.id_usuario,
                    u.id_rol,
                    r.nombre_rol AS rol,
                    r.nombre_rol,
                    u.nombre,
                    u.apellido,
                    CONCAT(u.nombre, ' ', u.apellido) AS nombre_completo,
                    u.rut,
                    u.email,
                    u.telefono,
                    u.estado,
                    u.fecha_registro,
                    u.ultimo_acceso
                FROM usuarios u
                INNER JOIN roles r ON u.id_rol = r.id_rol
                WHERE 1=1
            ";

            $params = [];
            if ($idUsuario) {
                $sql .= " AND u.id_usuario = :id_usuario";
                $params[':id_usuario'] = $idUsuario;
            }
            if ($search) {
                $sql .= " AND (u.nombre LIKE :s1 OR u.apellido LIKE :s2 OR u.rut LIKE :s3 OR u.email LIKE :s4)";
                $params[':s1'] = "%{$search}%";
                $params[':s2'] = "%{$search}%";
                $params[':s3'] = "%{$search}%";
                $params[':s4'] = "%{$search}%";
            }

            $sql .= " ORDER BY u.id_usuario ASC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $usuarios = $stmt->fetchAll();

            if ($idUsuario) {
                $user = $usuarios[0] ?? null;
                if (!$user) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Usuario no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                echo json_encode(['success' => true, 'data' => $user], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'message' => 'Usuarios obtenidos correctamente.',
                'data' => $usuarios
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PUT / PATCH: Actualizar Usuario ──────────────────────────────
        case 'PUT':
        case 'PATCH':
            $idUsuario = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_usuario']) ? (int)$_GET['id_usuario'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true) ?? [];

            if (!$idUsuario && isset($data['id_usuario'])) {
                $idUsuario = (int)$data['id_usuario'];
            } elseif (!$idUsuario && isset($data['id'])) {
                $idUsuario = (int)$data['id'];
            }

            if (!$idUsuario) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de usuario no especificado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $fields = [];
            $params = [':id_usuario' => $idUsuario];

            if (isset($data['nombre'])) {
                $nom = trim((string)$data['nombre']);
                if (mb_strlen($nom, 'UTF-8') > 100) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El nombre no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "nombre = :nombre";
                $params[':nombre'] = $nom;
            }
            if (isset($data['apellido'])) {
                $ape = trim((string)$data['apellido']);
                if (mb_strlen($ape, 'UTF-8') > 100) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El apellido no puede exceder los 100 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "apellido = :apellido";
                $params[':apellido'] = $ape;
            }
            if (isset($data['email']) || isset($data['correo'])) {
                $em = trim((string)($data['email'] ?? $data['correo']));
                if (!empty($em)) {
                    if (mb_strlen($em, 'UTF-8') > 150) {
                        http_response_code(400);
                        echo json_encode(['success' => false, 'message' => 'El correo electrónico no puede exceder los 150 caracteres.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $stmtEmail = $db->prepare("SELECT id_usuario FROM usuarios WHERE email = :email AND id_usuario != :id_usuario");
                    $stmtEmail->execute([':email' => $em, ':id_usuario' => $idUsuario]);
                    if ($stmtEmail->fetch()) {
                        http_response_code(409);
                        echo json_encode(['success' => false, 'message' => 'El correo electrónico ya está registrado.'], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                }
                $fields[] = "email = :email";
                $params[':email'] = $em;
            }
            if (isset($data['telefono'])) {
                $tel = trim((string)$data['telefono']);
                if (mb_strlen($tel, 'UTF-8') > 25) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El teléfono no puede exceder los 25 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "telefono = :telefono";
                $params[':telefono'] = $tel;
            }
            if (isset($data['rut'])) {
                $rutVal = trim((string)$data['rut']);
                if (empty($rutVal)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El RUT no puede estar vacío.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                if (mb_strlen($rutVal, 'UTF-8') > 20) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El RUT no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Validar RUT matemáticamente mediante Módulo 11 (AUD-07)
                if (!validarRutChileno($rutVal)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El RUT ingresado no es válido.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $rutLimpio     = limpiarRutChileno($rutVal);
                $rutFormateado = formatearRutChileno($rutVal);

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
                    ':raw'        => $rutVal,
                    ':id_usuario' => $idUsuario
                ]);
                if ($stmtRut->fetch()) {
                    http_response_code(409);
                    echo json_encode(['success' => false, 'message' => 'El RUT ya está registrado por otro usuario.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "rut = :rut";
                $params[':rut'] = $rutFormateado;
            }

            // Identificar usuario de la sesión actual
            $currentAdminId = (int)($_SESSION['usuario_id'] ?? 0);

            // CORRECCIÓN 3A: Impedir que un administrador modifique su propio rol y estado
            if ($idUsuario === $currentAdminId) {
                if (isset($data['id_rol']) || isset($data['rol']) || isset($data['estado']) || isset($data['activo'])) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'message' => 'Por seguridad, el administrador no puede modificar su propio rol o estado desde este endpoint.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            if (isset($data['id_rol']) || isset($data['rol'])) {
                $requestedRol = isset($data['id_rol']) ? (int)$data['id_rol'] : ($rolMap[strtolower(trim((string)$data['rol']))] ?? 0);
                // CORRECCIÓN 3B: Evitar elevación de privilegios (No permitir asignar rol 1 de Administrador)
                if ($requestedRol === 1) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'message' => 'No está permitido asignar el rol de Administrador mediante una actualización ordinaria.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                if ($requestedRol > 0 && in_array($requestedRol, [2, 3, 4], true)) {
                    $fields[] = "id_rol = :id_rol";
                    $params[':id_rol'] = $requestedRol;
                } else {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El rol solicitado no es válido.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            if (isset($data['estado'])) {
                $estadoInput = trim((string)$data['estado']);
                // CORRECCIÓN 3C: Validar los valores permitidos para el estado: 'activo', 'inactivo', 'bloqueado'
                if (!in_array($estadoInput, ['activo', 'inactivo', 'bloqueado'], true)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Estado no válido. Los valores permitidos son: activo, inactivo, bloqueado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                $fields[] = "estado = :estado";
                $params[':estado'] = $estadoInput;
            } elseif (isset($data['activo'])) {
                $fields[] = "estado = :estado";
                $params[':estado'] = ((int)$data['activo'] === 1) ? 'activo' : 'inactivo';
            }

            if (empty($fields)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'No se enviaron campos para actualizar.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "UPDATE usuarios SET " . implode(', ', $fields) . " WHERE id_usuario = :id_usuario";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);

            echo json_encode([
                'success' => true,
                'message' => 'Usuario actualizado correctamente.',
                'data' => [
                    'id_usuario' => $idUsuario,
                    'campos_actualizados' => count($fields)
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 3. POST: Crear Usuario o Generar Invitación Segura ─────────────
        case 'POST':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);
            if (!is_array($data)) {
                parse_str($rawInput, $data);
                if (!is_array($data) || empty($data)) {
                    $data = $_POST;
                }
            }

            // Sub-acción: Activar o desactivar usuario (POST compatible con IIS)
            $action = strtolower(trim((string)($data['action'] ?? $_GET['action'] ?? '')));
            if ($action === 'toggle') {
                $idUsuario = (int)($_GET['id'] ?? $_GET['id_usuario'] ?? $data['id_usuario'] ?? $data['id'] ?? 0);
                if ($idUsuario <= 0) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'ID de usuario no especificado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if (!array_key_exists('activo', $data) || !in_array($data['activo'], [0, 1, '0', '1'], true)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Debe indicar el estado activo (1) o inactivo (0).'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $currentAdminId = (int)($_SESSION['usuario_id'] ?? 0);
                if ($idUsuario === $currentAdminId) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'message' => 'Por seguridad, no puedes cambiar el estado de tu propia cuenta.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $stmtTarget = $db->prepare("SELECT id_usuario, id_rol, estado FROM usuarios WHERE id_usuario = :id LIMIT 1");
                $stmtTarget->execute([':id' => $idUsuario]);
                $targetUser = $stmtTarget->fetch(PDO::FETCH_ASSOC);
                if (!$targetUser) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Usuario no encontrado.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                if ((int)$targetUser['id_rol'] === 1) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'message' => 'No está permitido cambiar el estado de una cuenta Administrador desde este módulo.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $nuevoEstado = ((int)$data['activo'] === 1) ? 'activo' : 'inactivo';
                $stmtUpdate = $db->prepare("UPDATE usuarios SET estado = :estado WHERE id_usuario = :id_usuario");
                $stmtUpdate->execute([':estado' => $nuevoEstado, ':id_usuario' => $idUsuario]);

                http_response_code(200);
                echo json_encode([
                    'success' => true,
                    'message' => $nuevoEstado === 'activo' ? 'Usuario activado correctamente.' : 'Usuario desactivado correctamente.',
                    'data' => ['id_usuario' => $idUsuario, 'estado' => $nuevoEstado]
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Sub-acción: Generar Invitación Segura para Recepción o Veterinarios
            if ($action === 'invitar') {
                $targetId    = (int)($data['id_usuario'] ?? $data['id'] ?? $_GET['id'] ?? 0);
                $targetEmail = strtolower(trim((string)($data['email'] ?? $data['correo'] ?? $_GET['email'] ?? '')));

                if ($targetId > 0) {
                    $stmtTarget = $db->prepare("
                        SELECT id_usuario, id_rol, nombre, apellido, rut, email, estado 
                        FROM usuarios 
                        WHERE id_usuario = :id 
                        LIMIT 1
                    ");
                    $stmtTarget->execute([':id' => $targetId]);
                } elseif (!empty($targetEmail)) {
                    $stmtTarget = $db->prepare("
                        SELECT id_usuario, id_rol, nombre, apellido, rut, email, estado 
                        FROM usuarios 
                        WHERE LOWER(email) = :email 
                        LIMIT 1
                    ");
                    $stmtTarget->execute([':email' => $targetEmail]);
                } else {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Debe especificar el ID de usuario o correo electrónico del destinatario.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $targetUser = $stmtTarget->fetch();
                if (!$targetUser) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Usuario no encontrado para generar invitación.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Restricciones de seguridad por rol y estado (CORRECCIÓN 3D)
                $targetRol = (int)$targetUser['id_rol'];

                if ($targetRol === 1) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'La cuenta de Administrador debe activarse exclusivamente mediante el procedimiento seguro CLI.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if ($targetRol === 4) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Las invitaciones administrativas no aplican a clientes. Los clientes se auto-registran desde la web.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if (!in_array($targetRol, [2, 3], true)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'Solo se permite generar invitaciones para el personal de Recepción y Veterinarios.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                if ($targetUser['estado'] === 'bloqueado') {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'message' => 'La cuenta se encuentra bloqueada por seguridad. Debe desbloquearla antes de emitir una invitación.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                $userMail = strtolower(trim((string)$targetUser['email']));
                if (empty($userMail) || !filter_var($userMail, FILTER_VALIDATE_EMAIL)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'message' => 'El usuario no posee una dirección de correo válida configurada.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Invalidar tokens previos activos para este correo
                $stmtInval = $db->prepare("
                    UPDATE password_resets 
                    SET usado = 1 
                    WHERE LOWER(email) = :email AND usado = 0
                ");
                $stmtInval->execute([':email' => $userMail]);

                // Generar token criptográficamente seguro (32 bytes = 64 hex chars)
                $tokenRaw   = bin2hex(random_bytes(32));
                $tokenHash  = hash('sha256', $tokenRaw);

                // Calcular expiración mediante reloj de la base de datos (48 horas)
                $stmtExp = $db->query("SELECT DATE_ADD(NOW(), INTERVAL 48 HOUR) AS exp");
                $expiracion = (string)$stmtExp->fetchColumn();

                // Persistir exclusivamente el hash SHA-256 en password_resets con tipo 'invitacion' y reloj de BD
                $stmtTokenIns = $db->prepare("
                    INSERT INTO password_resets (email, tipo, token_hash, expiracion, usado, fecha_creacion)
                    VALUES (:email, 'invitacion', :token_hash, DATE_ADD(NOW(), INTERVAL 48 HOUR), 0, NOW())
                ");
                $stmtTokenIns->execute([
                    ':email'      => $userMail,
                    ':token_hash' => $tokenHash
                ]);

                // CORRECCIÓN 3 & 4: Construir URL canónica del enlace de invitación mediante APP_URL
                try {
                    $baseUrl   = obtenerAppUrl();
                    $inviteUrl = $baseUrl . '/restablecer-password.html?token=' . $tokenRaw;
                } catch (Throwable $eUrl) {
                    error_log("[PetLand Invite]: Error en URL canónica: " . $eUrl->getMessage());
                    $stmtInvalFail = $db->prepare("UPDATE password_resets SET usado = 1 WHERE token_hash = :hash");
                    $stmtInvalFail->execute([':hash' => $tokenHash]);
                    http_response_code(500);
                    echo json_encode(['success' => false, 'message' => 'Error de configuración de URL en el servidor.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // CORRECCIÓN 5: Control estricto de modalidad de entrega (automática vs manual autorizada)
                $modoEntrega = strtolower(trim((string)($data['modo_entrega'] ?? 'automatico')));
                $autorizacionManual = !empty($data['autorizacion_manual']) && ($data['autorizacion_manual'] === true || $data['autorizacion_manual'] === 'true' || $data['autorizacion_manual'] === 1 || $data['autorizacion_manual'] === '1');

                if ($modoEntrega === 'manual') {
                    if (!$autorizacionManual) {
                        // Rechazar entrega manual si no cuenta con autorización administrativa explícita
                        $stmtInvalFail = $db->prepare("UPDATE password_resets SET usado = 1 WHERE token_hash = :hash");
                        $stmtInvalFail->execute([':hash' => $tokenHash]);
                        http_response_code(403);
                        echo json_encode([
                            'success' => false,
                            'message' => 'La entrega manual de invitaciones requiere autorización administrativa explícita (autorizacion_manual).'
                        ], JSON_UNESCAPED_UNICODE);
                        exit;
                    }
                    $modoManual = true;
                } else {
                    $modoManual = false;
                }

                require_once __DIR__ . '/../utils/mailer.php';
                $mailSent = false;

                if (!$modoManual) {
                    if (function_exists('enviarCorreoRecuperacion')) {
                        try {
                            $mailSent = @enviarCorreoRecuperacion($userMail, $inviteUrl, $targetUser['nombre'] ?? '');
                        } catch (Throwable $eMail) {
                            error_log("[PetLand Mailer Error]: Error técnico al enviar invitación a {$userMail}: " . $eMail->getMessage());
                        }
                    }

                    // Si falló el envío de correo, invalidar el token inmediatamente y NO devolver invite_url
                    if (!$mailSent) {
                        $stmtInvalFail = $db->prepare("UPDATE password_resets SET usado = 1 WHERE token_hash = :hash");
                        $stmtInvalFail->execute([':hash' => $tokenHash]);
                        error_log("[PetLand Security Alert]: Fallo al enviar correo de invitación a {$userMail}. Token invalidado.");

                        http_response_code(502);
                        echo json_encode([
                            'success' => false,
                            'message' => 'No fue posible entregar el correo de invitación. El token ha sido invalidado por seguridad.',
                            'data' => [
                                'id_usuario' => (int)$targetUser['id_usuario'],
                                'email'      => $userMail,
                                'mail_sent'  => false
                            ]
                        ], JSON_UNESCAPED_UNICODE);
                        exit;
                    }

                    // En modalidad automática exitosa, NO se expone el enlace ni el token (Seguridad)
                    http_response_code(200);
                    echo json_encode([
                        'success' => true,
                        'message' => 'Invitación enviada exitosamente por correo electrónico.',
                        'data'    => [
                            'id_usuario' => (int)$targetUser['id_usuario'],
                            'email'      => $userMail,
                            'rol'        => (int)$targetUser['id_rol'],
                            'expiracion' => $expiracion,
                            'mail_sent'  => true
                        ]
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                } else {
                    // Modalidad manual autorizada por el administrador: entrega el enlace exclusivamente en la respuesta administrativa
                    http_response_code(200);
                    echo json_encode([
                        'success' => true,
                        'message' => 'Invitación generada para entrega manual autorizada.',
                        'data'    => [
                            'id_usuario' => (int)$targetUser['id_usuario'],
                            'email'      => $userMail,
                            'rol'        => (int)$targetUser['id_rol'],
                            'expiracion' => $expiracion,
                            'mail_sent'  => false,
                            'invite_url' => $inviteUrl
                        ]
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }
            }

            // Flujo regular de creación de usuario
            $nombre   = trim((string)($data['nombre'] ?? ''));
            $apellido = trim((string)($data['apellido'] ?? ''));
            $rut      = trim((string)($data['rut'] ?? ''));
            $email    = trim((string)($data['email'] ?? $data['correo'] ?? ''));
            $telefono = trim((string)($data['telefono'] ?? ''));
            $rawPassword = (string)($data['password'] ?? '');
            // Lista permitida estricta de roles para creación de usuarios (FASE 3D.4)
            // - Recepcionista: rol 2
            // - Veterinario: rol 3
            // - Cliente: rol 4 únicamente mediante flujo de registro público autorizado
            // - Administrador: rol 1 terminantemente prohibido
            $idRol = 0;
            if (isset($data['id_rol'])) {
                $idRol = (int)$data['id_rol'];
            } elseif (isset($data['rol'])) {
                $rKey = strtolower(trim((string)$data['rol']));
                if (isset($rolMap[$rKey])) {
                    $idRol = (int)$rolMap[$rKey];
                }
            }

            if ($idRol === 1) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'No está permitido crear cuentas de Administrador mediante este endpoint.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($idRol === 4) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Las cuentas de Cliente deben registrarse exclusivamente a través del portal de registro autorizado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if (!in_array($idRol, [2, 3], true)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Rol no permitido. Solo se permite crear usuarios para personal de Recepción (2) y Veterinarios (3).'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar estrictamente los estados permitidos: 'activo', 'inactivo', 'bloqueado'
            $estadoInput = isset($data['estado']) ? strtolower(trim((string)$data['estado'])) : 'inactivo';
            if (!in_array($estadoInput, ['activo', 'inactivo', 'bloqueado'], true)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Estado no válido. Los valores permitidos son: activo, inactivo, bloqueado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            $estado = $estadoInput;

            // Validar RUT estrictamente obligatorio (sin inventar RUTs)
            if (empty($rut)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El RUT es obligatorio.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar RUT matemáticamente mediante Módulo 11 (AUD-07)
            if (!validarRutChileno($rut)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El RUT ingresado no es válido.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $rutLimpio     = limpiarRutChileno($rut);
            $rutFormateado = formatearRutChileno($rut);

            // Validar campos obligatorios
            if (empty($nombre) || empty($apellido) || empty($email)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'Nombre, apellido, RUT y correo son obligatorios.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // H-04: Validación de longitud UTF-8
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
            if (mb_strlen($rut, 'UTF-8') > 20) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El RUT no puede exceder los 20 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (mb_strlen($email, 'UTF-8') > 150) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El correo electrónico no puede exceder los 150 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (!empty($telefono) && mb_strlen($telefono, 'UTF-8') > 25) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'El teléfono no puede exceder los 25 caracteres.'], JSON_UNESCAPED_UNICODE);
                exit;
            }
            if (trim($rawPassword) === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'La contraseña es obligatoria y no puede estar vacía ni compuesta solo por espacios.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $passError = validarPoliticaPassword($rawPassword);
            if ($passError !== null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => $passError], JSON_UNESCAPED_UNICODE);
                exit;
            }
            $password = $rawPassword;

            // Validar unicidad de correo electrónico
            $stmtEmailCheck = $db->prepare("SELECT id_usuario FROM usuarios WHERE email = :email LIMIT 1");
            $stmtEmailCheck->execute([':email' => $email]);
            if ($stmtEmailCheck->fetch()) {
                http_response_code(409);
                echo json_encode(['success' => false, 'message' => 'El correo electrónico ya está registrado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Validar unicidad de RUT ingresado (insensible a formato) (AUD-07)
            $stmtRutCheck = $db->prepare("
                SELECT id_usuario FROM usuarios 
                WHERE (REPLACE(REPLACE(rut, '.', ''), '-', '') = :clean 
                   OR rut = :format 
                   OR rut = :raw)
                LIMIT 1
            ");
            $stmtRutCheck->execute([
                ':clean'  => $rutLimpio,
                ':format' => $rutFormateado,
                ':raw'    => $rut
            ]);
            if ($stmtRutCheck->fetch()) {
                http_response_code(409);
                echo json_encode(['success' => false, 'message' => 'El RUT ya está registrado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $passHash = hashPasswordSeguro($password);

            $stmtInsert = $db->prepare("
                INSERT INTO usuarios (id_rol, nombre, apellido, rut, email, telefono, password_hash, estado, fecha_registro)
                VALUES (:id_rol, :nombre, :apellido, :rut, :email, :telefono, :password_hash, :estado, NOW())
            ");
            $stmtInsert->execute([
                ':id_rol'        => $idRol,
                ':nombre'        => $nombre,
                ':apellido'      => $apellido,
                ':rut'           => $rutFormateado,
                ':email'         => $email,
                ':telefono'      => $telefono,
                ':password_hash' => $passHash,
                ':estado'        => $estado
            ]);

            $newId = (int)$db->lastInsertId();

            http_response_code(201);
            echo json_encode([
                'success' => true,
                'message' => 'Usuario creado exitosamente.',
                'data' => ['id_usuario' => $newId]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Usuarios] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Ocurrió un error interno del servidor.'], JSON_UNESCAPED_UNICODE);
}
