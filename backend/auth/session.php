<?php
/**
 * Pet Land — Gestión Centralizada de Sesiones de Autenticación
 * Configuración segura de cookies de sesión y funciones auxiliares.
 */

if (session_status() === PHP_SESSION_NONE) {
    // Configuración segura para cookies de sesión (sin domain vacío para cumplir RFC 6265)
    $isSecure = (isset($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) === 'on') 
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https');

    $cookieParams = [
        'lifetime' => 0, // Expira al cerrar el navegador
        'path'     => '/',
        'secure'   => $isSecure,
        'httponly' => true,
        'samesite' => 'Lax'
    ];
    session_set_cookie_params($cookieParams);
    session_start();
}

/**
 * Control centralizado de timeout de sesión por inactividad (30 minutos / 1800 segundos)
 */
function verificarTimeoutSesion(): void {
    $timeoutInactividad = 1800; // 30 minutos (1800 segundos)

    if (isset($_SESSION['usuario_id']) && !empty($_SESSION['usuario_id'])) {
        $ahora = time();
        if (isset($_SESSION['last_activity'])) {
            $inactivo = $ahora - (int)$_SESSION['last_activity'];
            if ($inactivo > $timeoutInactividad) {
                // Sesión expirada por inactividad: destruir sesión limpia
                $_SESSION = [];
                if (ini_get("session.use_cookies")) {
                    $params = session_get_cookie_params();
                    setcookie(session_name(), '', time() - 42000,
                        $params["path"], $params["domain"],
                        $params["secure"], $params["httponly"]
                    );
                }
                @session_destroy();
                return;
            }
        }
        // Actualizar timestamp de última actividad para la petición activa
        $_SESSION['last_activity'] = $ahora;
    }
}

// Ejecutar comprobación automática de inactividad
verificarTimeoutSesion();

require_once __DIR__ . '/csrf.php';

// Garantizar que toda sesión autenticada disponga de su token anti-CSRF inicializado
if (isset($_SESSION['usuario_id']) && !empty($_SESSION['usuario_id']) && empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

/**
 * Verifica si el usuario actual ha iniciado sesión
 * 
 * @return bool
 */
function estaAutenticado(): bool {
    return isset($_SESSION['usuario_id']) && !empty($_SESSION['usuario_id']);
}

/**
 * Obtiene el ID del rol del usuario autenticado
 * 
 * @return int|null
 */
function obtenerIdRol(): ?int {
    return isset($_SESSION['id_rol']) ? (int)$_SESSION['id_rol'] : null;
}

/**
 * Obtiene los datos del usuario en sesión
 * 
 * @return array|null
 */
function obtenerUsuarioSesion(): ?array {
    if (!estaAutenticado()) {
        return null;
    }
    return [
        'id_usuario' => $_SESSION['usuario_id'],
        'nombre'     => $_SESSION['nombre'] ?? '',
        'apellido'   => $_SESSION['apellido'] ?? '',
        'email'      => $_SESSION['email'] ?? '',
        'id_rol'     => $_SESSION['id_rol'] ?? null,
        'rol'        => $_SESSION['rol'] ?? ''
    ];
}

// ── Manejo como Endpoint HTTP Autónomo ──────────────────────────────────────
if (isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === realpath(__FILE__)) {
    header('Content-Type: application/json; charset=utf-8');
    if (!headers_sent()) {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: SAMEORIGIN');
    }

    $action = $_GET['action'] ?? ($_POST['action'] ?? '');

    // 1. Cerrar sesión
    if ($action === 'logout') {
        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

        // 6. No permitir que una solicitud GET provoque el cierre de sesión (exigir POST)
        if ($method !== 'POST') {
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método no permitido. El cierre de sesión requiere método POST.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        // 2 & 4. Validar token CSRF: rechazar solicitudes sin token o con token inválido
        verificarCSRFToken();

        // 5. Destrucción correcta de sesión y cookies
        $_SESSION = [];
        if (ini_get("session.use_cookies")) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000,
                $params["path"], $params["domain"],
                $params["secure"], $params["httponly"]
            );
        }
        session_destroy();
        echo json_encode(['success' => true, 'message' => 'Sesión finalizada exitosamente.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 2. Verificar estado de sesión activa
    if (!estaAutenticado()) {
        http_response_code(401);
        echo json_encode([
            'success' => false,
            'autenticado' => false,
            'message' => 'No hay sesión activa.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $idUsuario = (int)$_SESSION['usuario_id'];
    $idRol     = (int)$_SESSION['id_rol'];
    $rol       = (string)($_SESSION['rol'] ?? '');

    // Si es Veterinario (id_rol = 3), resolver datos desde tabla profesionales y usuarios
    if ($idRol === 3) {
        require_once __DIR__ . '/../config/database.php';
        $db = getDB();
        $stmtProf = $db->prepare("
            SELECT 
                p.id_profesional,
                p.id_usuario,
                p.especialidad,
                p.nro_colegiatura,
                p.nro_colegiatura AS matricula_profesional,
                p.biografia,
                p.estado AS estado_profesional,
                u.nombre,
                u.apellido,
                CONCAT(u.nombre, ' ', u.apellido) AS nombre_completo,
                u.email,
                u.telefono,
                u.estado AS estado_usuario
            FROM profesionales p
            INNER JOIN usuarios u ON p.id_usuario = u.id_usuario
            WHERE p.id_usuario = :id_usuario
            LIMIT 1
        ");
        $stmtProf->execute([':id_usuario' => $idUsuario]);
        $prof = $stmtProf->fetch();

        if (!$prof) {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'autenticado' => true,
                'id_rol' => $idRol,
                'message' => 'El usuario no tiene una ficha profesional asociada.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $isActivo = ($prof['estado_profesional'] === 'activo' && $prof['estado_usuario'] === 'activo');

        echo json_encode([
            'success' => true,
            'autenticado' => true,
            'id_rol' => $idRol,
            'rol' => $rol,
            'activo' => $isActivo,
            'data' => [
                'id_usuario'            => $idUsuario,
                'id_profesional'        => (int)$prof['id_profesional'],
                'nombre'                => $prof['nombre'],
                'apellido'              => $prof['apellido'],
                'nombre_completo'       => $prof['nombre_completo'],
                'email'                 => $prof['email'],
                'telefono'              => $prof['telefono'],
                'especialidad'          => $prof['especialidad'],
                'nro_colegiatura'       => $prof['nro_colegiatura'],
                'matricula_profesional' => $prof['matricula_profesional'],
                'biografia'             => $prof['biografia'],
                'estado'                => $prof['estado_profesional'],
                'id_rol'                => $idRol,
                'rol'                   => $rol
            ]
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // Otros roles
    echo json_encode([
        'success' => true,
        'autenticado' => true,
        'id_rol' => $idRol,
        'rol' => $rol,
        'data' => obtenerUsuarioSesion()
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
