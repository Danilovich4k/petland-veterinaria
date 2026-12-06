<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Opiniones y Reseñas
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

try {
    switch ($method) {
        // ── 1. GET: Consultar Opiniones ─────────────────────────────────────
        case 'GET':
            $idOpinion = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_opinion']) ? (int)$_GET['id_opinion'] : null);
            $estado = isset($_GET['estado']) && $_GET['estado'] !== 'all' ? trim((string)$_GET['estado']) : null;

            $sql = "
                SELECT
                    op.id_opinion,
                    op.id_cliente,
                    op.calificacion,
                    op.comentario,
                    op.estado,
                    op.fecha_registro,
                    CONCAT(u.nombre, ' ', u.apellido) AS nombre_cliente,
                    u.email AS email_cliente
                FROM opiniones op
                INNER JOIN clientes cl ON op.id_cliente = cl.id_cliente
                INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
                WHERE 1=1
            ";

            $params = [];
            if ($idOpinion) {
                $sql .= " AND op.id_opinion = :id_opinion";
                $params[':id_opinion'] = $idOpinion;
            }
            if ($estado) {
                $sql .= " AND op.estado = :estado";
                $params[':estado'] = $estado;
            }

            $sql .= " ORDER BY op.id_opinion DESC";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $opiniones = $stmt->fetchAll();

            if ($idOpinion) {
                $op = $opiniones[0] ?? null;
                if (!$op) {
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'Opinión no encontrada.'], JSON_UNESCAPED_UNICODE);
                    exit;
                }
                echo json_encode(['success' => true, 'data' => $op], JSON_UNESCAPED_UNICODE);
                exit;
            }

            echo json_encode([
                'success' => true,
                'message' => 'Opiniones obtenidas correctamente.',
                'data' => $opiniones
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PUT / PATCH: Moderar / Actualizar Estado de Opinión ───────────
        case 'PUT':
        case 'PATCH':
            $idOpinion = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_opinion']) ? (int)$_GET['id_opinion'] : 0);
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true) ?? [];

            if (!$idOpinion && isset($data['id_opinion'])) {
                $idOpinion = (int)$data['id_opinion'];
            } elseif (!$idOpinion && isset($data['id'])) {
                $idOpinion = (int)$data['id'];
            }

            if (!$idOpinion) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'ID de opinión no especificado.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $fields = [];
            $params = [':id_opinion' => $idOpinion];

            if (isset($data['estado'])) {
                $fields[] = "estado = :estado";
                $params[':estado'] = trim((string)$data['estado']);
            }
            if (isset($data['calificacion'])) {
                $fields[] = "calificacion = :calificacion";
                $params[':calificacion'] = (int)$data['calificacion'];
            }
            if (isset($data['comentario'])) {
                $fields[] = "comentario = :comentario";
                $params[':comentario'] = trim((string)$data['comentario']);
            }

            if (empty($fields)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'message' => 'No se enviaron campos para actualizar.'], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $sql = "UPDATE opiniones SET " . implode(', ', $fields) . " WHERE id_opinion = :id_opinion";
            $stmt = $db->prepare($sql);
            $stmt->execute($params);

            echo json_encode([
                'success' => true,
                'message' => 'Opinión actualizada correctamente.',
                'data' => ['id_opinion' => $idOpinion]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode(['success' => false, 'message' => 'Método no permitido.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Opiniones] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Ocurrió un error interno del servidor.'], JSON_UNESCAPED_UNICODE);
}
