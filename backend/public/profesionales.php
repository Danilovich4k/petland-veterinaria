<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint Público de Profesionales Veterinarios (Solo Lectura)
 *
 * Devuelve el listado de profesionales veterinarios activos registrados en MySQL
 * para su despliegue dinámico en la sección pública "Nuestra comunidad veterinaria" (index.html).
 */

header('Content-Type: application/json; charset=utf-8');
if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

// 1. Validar Método HTTP (Solo GET permitido)
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'message' => 'Método no permitido. Solo se aceptan peticiones GET.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

require_once __DIR__ . '/../config/database.php';

try {
    $db = getDB();

    // Consultar solo profesionales activos con sus datos públicos
    $sql = "
        SELECT 
            p.id_profesional,
            COALESCE(NULLIF(TRIM(p.nombre), ''), u.nombre) AS nombre,
            COALESCE(NULLIF(TRIM(p.apellido), ''), u.apellido) AS apellido,
            p.especialidad,
            p.experiencia_anos,
            p.universidad,
            p.foto_url,
            p.biografia,
            p.estado
        FROM profesionales p
        LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
        WHERE p.estado = 'activo'
        ORDER BY p.id_profesional ASC
    ";

    $stmt = $db->query($sql);
    $profesionales = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // Sanitización de fotografías: permitir rutas relativas seguras (incluidas cargas de uploads/),
    // bloqueando intentos de directory traversal o rutas absolutas de servidor.
    foreach ($profesionales as &$prof) {
        if (!empty($prof['foto_url'])) {
            $foto = trim((string)$prof['foto_url']);
            if (
                strpos($foto, '..') !== false ||
                strpos($foto, ':') !== false ||
                strpos($foto, '\\') !== false ||
                strpos($foto, '/') === 0
            ) {
                $prof['foto_url'] = null;
            } else {
                $prof['foto_url'] = $foto;
            }
        }
    }
    unset($prof);

    echo json_encode([
        'success' => true,
        'message' => 'Profesionales obtenidos correctamente.',
        'data' => $profesionales
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error al obtener la lista de profesionales.'
    ], JSON_UNESCAPED_UNICODE);
}
