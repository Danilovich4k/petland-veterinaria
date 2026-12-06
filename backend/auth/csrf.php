<?php
/**
 * Pet Land — Módulo Centralizado de Protección Anti-CSRF
 * Generación, obtención y validación de tokens anti-CSRF por sesión.
 */

require_once __DIR__ . '/session.php';

/**
 * Obtiene o genera el token CSRF activo para la sesión actual.
 *
 * @return string Token CSRF hexadecimal de 64 caracteres (32 bytes random)
 */
function obtenerCSRFToken(): string {
    if (session_status() === PHP_SESSION_NONE) {
        session_start();
    }
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return (string)$_SESSION['csrf_token'];
}

/**
 * Valida el token CSRF enviado en la petición HTTP contra el token almacenado en la sesión.
 * Interrumpe inmediatamente la ejecución con HTTP 403 JSON si el token es inválido o no se proporcionó en métodos mutadores (POST, PUT, DELETE, PATCH).
 */
function verificarCSRFToken(): void {
    if (session_status() === PHP_SESSION_NONE) {
        session_start();
    }
    
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    
    if (in_array($method, ['POST', 'PUT', 'DELETE', 'PATCH'], true)) {
        $headerToken = '';
        
        // 1. Buscar en encabezados HTTP
        if (function_exists('getallheaders')) {
            $headers = getallheaders();
            foreach ($headers as $key => $val) {
                if (strtolower($key) === 'x-csrf-token') {
                    $headerToken = (string)$val;
                    break;
                }
            }
        }
        
        if (empty($headerToken) && isset($_SERVER['HTTP_X_CSRF_TOKEN'])) {
            $headerToken = (string)$_SERVER['HTTP_X_CSRF_TOKEN'];
        }
        if (empty($headerToken) && isset($_SERVER['REDIRECT_HTTP_X_CSRF_TOKEN'])) {
            $headerToken = (string)$_SERVER['REDIRECT_HTTP_X_CSRF_TOKEN'];
        }
        
        // 2. Buscar en POST o JSON input
        $bodyToken = $_POST['csrf_token'] ?? '';
        if (empty($bodyToken)) {
            $rawInput = file_get_contents('php://input');
            if (!empty($rawInput)) {
                $decoded = json_decode($rawInput, true);
                if (is_array($decoded) && isset($decoded['csrf_token'])) {
                    $bodyToken = (string)$decoded['csrf_token'];
                }
            }
        }
        
        $tokenRecibido = !empty($headerToken) ? $headerToken : $bodyToken;
        $tokenSesion = $_SESSION['csrf_token'] ?? '';

        if (empty($tokenRecibido) || empty($tokenSesion) || !hash_equals($tokenSesion, $tokenRecibido)) {
            http_response_code(403);
            header('Content-Type: application/json; charset=utf-8');
            echo json_encode([
                'success' => false,
                'message' => 'Error de validación anti-CSRF. Petición rechazada.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }
    }
}

// ── Manejo como Endpoint GET Autónomo ──────────────────────────────────────
$scriptFilename = basename($_SERVER['SCRIPT_FILENAME'] ?? '');
$scriptName     = basename($_SERVER['SCRIPT_NAME'] ?? '');
$phpSelf        = basename($_SERVER['PHP_SELF'] ?? '');
$requestUri     = $_SERVER['REQUEST_URI'] ?? '';

$esEndpointAutonomo = ($scriptFilename === 'csrf.php' 
    || $scriptName === 'csrf.php' 
    || $phpSelf === 'csrf.php' 
    || (strpos($requestUri, 'csrf.php') !== false));

if ($esEndpointAutonomo) {
    header('Content-Type: application/json; charset=utf-8');
    if (!headers_sent()) {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: SAMEORIGIN');
    }
    $token = obtenerCSRFToken();
    session_write_close();
    echo json_encode([
        'success'    => true,
        'csrf_token' => $token
    ], JSON_UNESCAPED_UNICODE);
    exit;
}
