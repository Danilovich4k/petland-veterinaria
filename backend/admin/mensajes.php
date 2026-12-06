<?php
declare(strict_types=1);

/**
 * Pet Land — API Administrativa de Gestión de Mensajes de Contacto
 * Base de Datos Oficial: pet_land (Tabla: mensajes_contacto)
 *
 * Endpoints:
 * - GET    /backend/admin/mensajes.php             -> Listar todos los mensajes (soporta ?estado= y ?search=)
 * - GET    /backend/admin/mensajes.php?id=X        -> Obtener detalle de un mensaje específico
 * - PATCH  /backend/admin/mensajes.php?id=X        -> Actualizar estado del mensaje (pendiente, leido, respondido, archivado)
 * - PUT    /backend/admin/mensajes.php?id=X        -> Alias de PATCH para compatibilidad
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

// 1. Validar autenticación de sesión
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Validar rol (Administrador id_rol = 1 o Recepcionista id_rol = 2)
$idRolMsg = obtenerIdRol();
if ($idRolMsg !== 1 && $idRolMsg !== 2) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$db = getDB();

try {
    switch ($method) {
        // ── 1. GET: Consultar Mensajes de Contacto ───────────────────────────
        case 'GET':
            $idMensaje = isset($_GET['id']) 
                ? (int)$_GET['id'] 
                : (isset($_GET['id_mensaje']) ? (int)$_GET['id_mensaje'] : null);

            // Caso A: Detalle de un mensaje específico
            if ($idMensaje && $idMensaje > 0) {
                $stmtDetalle = $db->prepare("
                    SELECT 
                        id_mensaje,
                        nombre,
                        email,
                        asunto,
                        mensaje,
                        estado,
                        ip_origen,
                        fecha_envio
                    FROM mensajes_contacto
                    WHERE id_mensaje = :id
                    LIMIT 1
                ");
                $stmtDetalle->execute([':id' => $idMensaje]);
                $mensaje = $stmtDetalle->fetch();

                if (!$mensaje) {
                    http_response_code(404);
                    echo json_encode([
                        'success' => false,
                        'message' => 'Mensaje de contacto no encontrado.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit;
                }

                // Ocultar metadatos técnicos de red (ip_origen) a roles no administradores
                if ($idRolMsg !== 1) {
                    unset($mensaje['ip_origen']);
                }

                echo json_encode([
                    'success' => true,
                    'message' => 'Mensaje obtenido correctamente.',
                    'data'    => $mensaje
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Caso B: Listado general con filtros y búsqueda
            $estado = isset($_GET['estado']) && $_GET['estado'] !== 'all' && $_GET['estado'] !== ''
                ? trim((string)$_GET['estado']) 
                : null;
            
            $search = isset($_GET['search']) 
                ? trim((string)$_GET['search']) 
                : '';

            $sql = "
                SELECT 
                    id_mensaje,
                    nombre,
                    email,
                    asunto,
                    mensaje,
                    estado,
                    ip_origen,
                    fecha_envio
                FROM mensajes_contacto
                WHERE 1=1
            ";

            $params = [];

            // Filtro por estado válido
            $estadosValidos = ['pendiente', 'leido', 'respondido', 'archivado'];
            if ($estado !== null && in_array($estado, $estadosValidos, true)) {
                $sql .= " AND estado = :estado";
                $params[':estado'] = $estado;
            }

            // Filtro por búsqueda de texto (nombre, email o asunto)
            if ($search !== '') {
                $sql .= " AND (nombre LIKE :search_nombre OR email LIKE :search_email OR asunto LIKE :search_asunto)";
                $params[':search_nombre'] = '%' . $search . '%';
                $params[':search_email']  = '%' . $search . '%';
                $params[':search_asunto'] = '%' . $search . '%';
            }

            $sql .= " ORDER BY fecha_envio DESC, id_mensaje DESC";

            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            $mensajes = $stmt->fetchAll();

            // Ocultar metadatos de red (ip_origen) a personal de recepción
            if ($idRolMsg !== 1 && is_array($mensajes)) {
                foreach ($mensajes as &$m) {
                    unset($m['ip_origen']);
                }
                unset($m);
            }

            echo json_encode([
                'success' => true,
                'message' => 'Mensajes obtenidos correctamente.',
                'total'   => count($mensajes),
                'data'    => $mensajes
            ], JSON_UNESCAPED_UNICODE);
            break;

        // ── 2. PATCH / PUT: Actualizar Estado del Mensaje ────────────────────
        case 'PATCH':
        case 'PUT':
            $idMensaje = isset($_GET['id']) 
                ? (int)$_GET['id'] 
                : (isset($_GET['id_mensaje']) ? (int)$_GET['id_mensaje'] : 0);

            $rawInput = file_get_contents('php://input');
            $data = [];

            if (!empty($rawInput)) {
                $jsonData = json_decode($rawInput, true);
                if (is_array($jsonData)) {
                    $data = $jsonData;
                }
            }

            if (empty($data)) {
                $data = $_POST;
            }

            if (!$idMensaje && isset($data['id_mensaje'])) {
                $idMensaje = (int)$data['id_mensaje'];
            } elseif (!$idMensaje && isset($data['id'])) {
                $idMensaje = (int)$data['id'];
            }

            if (!$idMensaje || $idMensaje <= 0) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'ID de mensaje no especificado o inválido.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            $nuevoEstado = isset($data['estado']) ? trim((string)$data['estado']) : '';
            $estadosPermitidos = ['pendiente', 'leido', 'respondido', 'archivado'];

            if (!in_array($nuevoEstado, $estadosPermitidos, true)) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'message' => 'Estado no válido. Los estados permitidos son: ' . implode(', ', $estadosPermitidos) . '.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Restricción RBAC: Solo el Administrador (id_rol = 1) puede archivar mensajes
            if ($idRolMsg === 2 && $nuevoEstado === 'archivado') {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'Acceso denegado: Solo el Administrador tiene autorización para archivar mensajes de contacto.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Verificar existencia previa del registro
            $stmtCheck = $db->prepare("SELECT id_mensaje FROM mensajes_contacto WHERE id_mensaje = :id LIMIT 1");
            $stmtCheck->execute([':id' => $idMensaje]);
            if (!$stmtCheck->fetch()) {
                http_response_code(404);
                echo json_encode([
                    'success' => false,
                    'message' => 'El mensaje que intentas actualizar no existe en la base de datos.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }

            // Actualizar estado
            $stmtUpdate = $db->prepare("
                UPDATE mensajes_contacto 
                SET estado = :estado 
                WHERE id_mensaje = :id
            ");
            $stmtUpdate->execute([
                ':estado' => $nuevoEstado,
                ':id'     => $idMensaje
            ]);

            echo json_encode([
                'success' => true,
                'message' => 'Estado del mensaje actualizado correctamente a "' . $nuevoEstado . '".',
                'data'    => [
                    'id_mensaje' => $idMensaje,
                    'estado'     => $nuevoEstado
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Método no permitido. Solo se aceptan GET, PATCH y PUT.'
            ], JSON_UNESCAPED_UNICODE);
            break;
    }

} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Mensajes] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar la solicitud.'
    ], JSON_UNESCAPED_UNICODE);
}
