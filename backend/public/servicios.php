<?php
declare(strict_types=1);

/**
 * Pet Land — Endpoint Público de Servicios Médicos Veterinarios (Solo Lectura)
 *
 * Devuelve el catálogo oficial de servicios clínicos activos registrados en MySQL
 * para su despliegue dinámico en la sección pública "Nuestros Servicios" (index.html).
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

    // Consultar solo servicios activos
    $sql = "
        SELECT 
            id_servicio,
            nombre_servicio,
            descripcion,
            precio,
            duracion_minutos,
            estado
        FROM servicios
        WHERE estado = 'activo'
        ORDER BY id_servicio ASC
    ";

    $stmt = $db->query($sql);
    $servicios = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // Formatear valores numéricos de forma consistente
    foreach ($servicios as &$s) {
        $s['id_servicio'] = (int)$s['id_servicio'];
        $s['precio'] = (float)$s['precio'];
        $s['precio_formateado'] = '$' . number_format($s['precio'], 0, ',', '.');
        $s['duracion_minutos'] = (int)$s['duracion_minutos'];
    }
    unset($s);

    http_response_code(200);
    echo json_encode([
        'success' => true,
        'message' => 'Servicios obtenidos correctamente.',
        'data'    => $servicios
    ], JSON_UNESCAPED_UNICODE);
    exit;

} catch (\Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'No fue posible obtener el catálogo de servicios clínicos en este momento.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

