<?php
declare(strict_types=1);

/**
 * Pet Land — Servidor de Guardia: Panel Cliente (Portal Tutor)
 * Control de acceso del lado del servidor para panel-cliente.html.
 * Valida sesión activa y rol exclusivo 4 (Cliente / Tutor) antes de despachar el contenido HTML.
 */

require_once __DIR__ . '/backend/auth/session.php';

// 1. Validar autenticación en el servidor
if (!estaAutenticado()) {
    header('Location: login.html');
    exit;
}

// 2. Validar rol exclusivo Cliente / Tutor (id_rol = 4) en el servidor
if (obtenerIdRol() !== 4) {
    http_response_code(403);
    header('Location: login.html?error=unauthorized', true, 403);
    exit;
}

// 3. Cabeceras seguras para vista autenticada
if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Content-Type: text/html; charset=utf-8');
}

// 4. Despachar el contenido del portal cliente
$panelFile = __DIR__ . '/panel-cliente.html';
if (file_exists($panelFile) && is_readable($panelFile)) {
    readfile($panelFile);
} else {
    http_response_code(500);
    echo '<!DOCTYPE html><html><body><h1>Error interno: no se pudo cargar el portal del cliente.</h1></body></html>';
}
exit;

