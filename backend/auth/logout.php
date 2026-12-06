<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint de Cierre de Sesión (Logout)
 * Destruye la sesión activa y elimina las cookies correspondientes.
 */

require_once __DIR__ . '/session.php';

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method !== 'POST') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => 'Método no permitido. El cierre de sesión requiere método POST.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

verificarCSRFToken();

$_SESSION = [];
if (ini_get("session.use_cookies")) {
    $params = session_get_cookie_params();
    setcookie(session_name(), '', time() - 42000,
        $params["path"], $params["domain"],
        $params["secure"], $params["httponly"]
    );
}
session_destroy();

echo json_encode([
    'success' => true,
    'message' => 'Sesión finalizada exitosamente.'
], JSON_UNESCAPED_UNICODE);
