<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa: Solicitudes de Reposición de Inventario
 * Módulo: Administración / Gestión de Compras y Farmacia
 * Base de Datos: pet_land (Tabla: solicitudes_reposicion)
 * 
 * Acceso exclusivo: Administrador (id_rol = 1)
 * Operaciones:
 * - GET: Consultar listado y detalle de solicitudes de reposición
 * - PATCH / POST / PUT: Aprobar o Rechazar solicitud pendiente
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

// 1. Validar autenticación
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Validar rol exclusivo Administrador (id_rol = 1)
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
        // ── 1. GET: Consultar Solicitudes de Reposición ─────────────────────────
        case 'GET':
            $idSolicitud = isset($_GET['id']) ? (int)$_GET['id'] : (isset($_GET['id_solicitud']) ? (int)$_GET['id_solicitud'] : 0);
            $estado      = isset($_GET['estado']) ? trim((string)$_GET['estado']) : '';
            $prioridad   = isset($_GET['prioridad']) ? trim((string)$_GET['prioridad']) : '';
            $buscar      = isset($_GET['buscar']) ? trim((string)$_GET['buscar']) : (isset($_GET['search']) ? trim((string)$_GET['search']) : '');

            $sql = "
                SELECT
                    s.id_solicitud,
                    s.id_producto,
                    p.sku,
                    p.nombre AS nombre_producto,
                    p.categoria,
                    p.unidad_medida,
                    p.stock_actual,
                    p.stock_minimo,
                    s.id_usuario_solicita,
                    CONCAT(uSol.nombre, ' ', uSol.apellido) AS nombre_solicitante,
                    uSol.email AS email_solicitante,
                    s.id_usuario_resolucion,
                    CASE 
                        WHEN uRes.id_usuario IS NOT NULL THEN CONCAT(uRes.nombre, ' ', uRes.apellido)
                        ELSE NULL
                    END AS nombre_resolucion,
                    s.cantidad_solicitada,
                    s.prioridad,
                    s.observaciones,
                    s.estado,
                    s.fecha_solicitud,
                    s.fecha_resolucion
                FROM solicitudes_reposicion s
                INNER JOIN productos p ON s.id_producto = p.id_producto
                INNER JOIN usuarios uSol ON s.id_usuario_solicita = uSol.id_usuario
                LEFT JOIN usuarios uRes ON s.id_usuario_resolucion = uRes.id_usuario
                WHERE 1=1
            ";

            $params = [];

            // Filtro por ID específico de solicitud
            if ($idSolicitud > 0) {
                $sql .= " AND s.id_solicitud = :id_solicitud";
                $params[':id_solicitud'] = $idSolicitud;
            }

            // Filtro por estado
            $estadosPermitidos = ['Pendiente', 'Aprobada', 'Recibida', 'Rechazada'];
            if (!empty($estado) && $estado !== 'all' && in_array($estado, $estadosPermitidos, true)) {
                $sql .= " AND s.estado = :estado";
                $params[':estado'] = $estado;
            }

            // Filtro por prioridad
            $prioridadesPermitidas = ['Normal', 'Alta', 'Urgente'];
            if (!empty($prioridad) && $prioridad !== 'all' && in_array($prioridad, $prioridadesPermitidas, true)) {
                $sql .= " AND s.prioridad = :prioridad";
                $params[':prioridad'] = $prioridad;
            }

            // Búsqueda por SKU, nombre del producto o nombre del solicitante
            if (!empty($buscar)) {
                $buscarClean = mb_substr($buscar, 0, 100);
                $sql .= " AND (
                    p.sku LIKE :buscar 
                    OR p.nombre LIKE :buscar 
                    OR CONCAT(uSol.nombre, ' ', uSol.apellido) LIKE :buscar
                )";
                $params[':buscar'] = '%' . $buscarClean . '%';
            }

            $sql .= " ORDER BY s.fecha_solicitud DESC, s.id_solicitud DESC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $solicitudes = $stmt->fetchAll();

            $total = count($solicitudes);

            echo json_encode([
                'success' => true,
                'message' => $total > 0 ? 'Solicitudes obtenidas correctamente.' : 'No hay solicitudes registradas.',
                'data'    => [
                    'total'       => $total,
                    'solicitudes' => $solicitudes ?: []
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PATCH / POST / PUT: Aprobar / Rechazar Solicitud de Reposición ─
        case 'PATCH':
        case 'POST':
        case 'PUT':
            $rawInput = file_get_contents('php://input');
            $data = json_decode($rawInput, true);

            // Fallback a $_POST si no vino JSON válido
            if (!is_array($data)) {
                $data = $_POST;
            }

            // 1. Obtener y validar id_solicitud
            $idSolicitud = isset($_GET['id']) ? (int)$_GET['id'] : (
                isset($_GET['id_solicitud']) ? (int)$_GET['id_solicitud'] : (
                    isset($data['id_solicitud']) ? (int)$data['id_solicitud'] : (
                        isset($data['id']) ? (int)$data['id'] : 0
                    )
                )
            );

            if ($idSolicitud <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'El identificador de solicitud (id_solicitud) debe ser un entero positivo válido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 2. Determinar y validar la acción / nuevo estado
            $rawAccion = trim((string)($data['accion'] ?? $data['action'] ?? $data['estado'] ?? ''));
            $accionLower = mb_strtolower($rawAccion);

            $nuevoEstado = null;
            if ($accionLower === 'aprobar' || $accionLower === 'aprobada') {
                $nuevoEstado = 'Aprobada';
            } elseif ($accionLower === 'rechazar' || $accionLower === 'rechazada') {
                $nuevoEstado = 'Rechazada';
            } else {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Acción no permitida. Solo se admite "aprobar" o "rechazar".'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 3. Obtener el ID del administrador autenticado estrictamente desde la sesión PHP
            $idUsuarioResolucion = (int)$_SESSION['usuario_id'];
            if ($idUsuarioResolucion <= 0) {
                http_response_code(401);
                echo json_encode([
                    'success' => false,
                    'message' => 'Sesión de administrador inválida.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 4. Iniciar transacción PDO para atomicidad
            $db->beginTransaction();

            // 5. Verificar existencia y estado actual de la solicitud
            $stmtCheck = $db->prepare("SELECT id_solicitud, estado FROM solicitudes_reposicion WHERE id_solicitud = :id_solicitud FOR UPDATE");
            $stmtCheck->execute([':id_solicitud' => $idSolicitud]);
            $solicitudActual = $stmtCheck->fetch();

            if (!$solicitudActual) {
                $db->rollBack();
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'La solicitud de reposición no existe.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            if ($solicitudActual['estado'] !== 'Pendiente') {
                $db->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'La solicitud ya fue procesada y no puede modificarse.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // 6. Ejecutar UPDATE con protección WHERE estado = 'Pendiente'
            // IMPORTANTE: NO modificar productos.stock_actual NI lotes_productos
            $stmtUpdate = $db->prepare("
                UPDATE solicitudes_reposicion
                SET
                    estado = :nuevo_estado,
                    id_usuario_resolucion = :id_usuario_resolucion,
                    fecha_resolucion = CURRENT_TIMESTAMP
                WHERE
                    id_solicitud = :id_solicitud
                    AND estado = 'Pendiente'
            ");

            $stmtUpdate->execute([
                ':nuevo_estado'           => $nuevoEstado,
                ':id_usuario_resolucion' => $idUsuarioResolucion,
                ':id_solicitud'          => $idSolicitud
            ]);

            if ($stmtUpdate->rowCount() === 0) {
                $db->rollBack();
                http_response_code(409);
                echo json_encode([
                    'success' => false,
                    'message' => 'La solicitud ya fue procesada por otra acción simultánea y no puede modificarse.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Confirmar transacción
            $db->commit();

            $mensajeExito = ($nuevoEstado === 'Aprobada') 
                ? 'Solicitud aprobada correctamente.' 
                : 'Solicitud rechazada correctamente.';

            http_response_code(200);
            echo json_encode([
                'success' => true,
                'message' => $mensajeExito,
                'data'    => [
                    'id_solicitud' => $idSolicitud,
                    'estado'       => $nuevoEstado
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método no permitido. Solo se admite GET, PATCH o POST.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) {
        $db->rollBack();
    }
    error_log('[PetLand Admin Error - Solicitudes Reposición] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar la solicitud de reposición.'
    ], JSON_UNESCAPED_UNICODE);
}
