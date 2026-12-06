<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Ficha Médica Individual de Mascota
 * Consulta detallada con validación estricta de propiedad (403 Forbidden ante mascotas ajenas).
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../config/database.php';
require_once __DIR__ . '/../auth/session.php';

if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Sesión no iniciada.'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Control de Acceso RBAC: Rol Cliente (id_rol = 4)
if (obtenerIdRol() !== 4) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado. Este recurso es exclusivo para clientes tutores.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$db = getDB();

try {
    // 1. Obtener id_cliente autenticado
    $stmtCli = $db->prepare("
        SELECT cl.id_cliente, u.nombre, u.apellido, CONCAT(u.nombre, ' ', u.apellido) AS nombre_tutor
        FROM clientes cl
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        WHERE cl.id_usuario = :id_usuario
        LIMIT 1
    ");
    $stmtCli->execute([':id_usuario' => $idUsuario]);
    $tutorData = $stmtCli->fetch();

    if (!$tutorData) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Cliente no registrado.'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $idCliente = (int)$tutorData['id_cliente'];

    // 2. Determinar id_mascota (Si no se especifica, seleccionar la primera mascota activa del cliente)
    $idMascota = isset($_GET['id_mascota']) ? (int)$_GET['id_mascota'] : (isset($_GET['id']) ? (int)$_GET['id'] : 0);

    if (!$idMascota) {
        $stmtFirst = $db->prepare("SELECT id_mascota FROM mascotas WHERE id_cliente = :id_cliente AND estado = 'activo' ORDER BY id_mascota ASC LIMIT 1");
        $stmtFirst->execute([':id_cliente' => $idCliente]);
        $idMascota = (int)$stmtFirst->fetchColumn();
    }

    if (!$idMascota) {
        echo json_encode([
            'success' => true,
            'data'    => null,
            'message' => 'Aún no tienes mascotas registradas en la clínica.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 3. VALIDACIÓN ESTRICTA DE PROPIEDAD: Comprobar que la mascota pertenezca al cliente autenticado
    $stmtPet = $db->prepare("
        SELECT 
            m.id_mascota,
            m.id_cliente,
            m.nombre,
            m.especie,
            m.raza,
            m.sexo,
            m.fecha_nacimiento,
            m.peso_kg,
            m.color,
            m.microchip,
            m.alergias_notas,
            m.foto_url,
            m.estado,
            m.fecha_creacion
        FROM mascotas m
        WHERE m.id_mascota = :id_mascota AND m.id_cliente = :id_cliente
        LIMIT 1
    ");
    $stmtPet->execute([':id_mascota' => $idMascota, ':id_cliente' => $idCliente]);
    $mascota = $stmtPet->fetch();

    if (!$mascota) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'Acceso no autorizado: la mascota solicitada no pertenece a tu cuenta.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    // 4. Obtener Vacunas
    $stmtVacunas = $db->prepare("
        SELECT 
            v.id_vacuna,
            v.nombre_vacuna,
            v.lote,
            DATE_FORMAT(v.fecha_aplicacion, '%d/%m/%Y') AS fecha_aplicacion,
            DATE_FORMAT(v.fecha_proxima_dosis, '%d/%m/%Y') AS fecha_proxima_dosis,
            v.observaciones,
            COALESCE(CONCAT('Dr(a). ', u.nombre, ' ', u.apellido), 'Equipo Veterinario Pet Land') AS profesional
        FROM vacunas v
        LEFT JOIN profesionales p ON v.id_profesional = p.id_profesional
        LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
        WHERE v.id_mascota = :id_mascota
        ORDER BY v.fecha_aplicacion DESC
    ");
    $stmtVacunas->execute([':id_mascota' => $idMascota]);
    $vacunas = $stmtVacunas->fetchAll();

    // 5. Obtener Consultas y Atenciones
    $stmtConsultas = $db->prepare("
        SELECT 
            f.id_ficha,
            DATE_FORMAT(f.fecha_atencion, '%d/%m/%Y %H:%i') AS fecha_atencion,
            f.motivo_consulta,
            f.diagnostico,
            f.tratamiento,
            f.observaciones,
            f.temperatura,
            f.peso_actual,
            f.frecuencia_cardiaca,
            COALESCE(CONCAT('Dr(a). ', u.nombre, ' ', u.apellido), 'Equipo Veterinario Pet Land') AS profesional
        FROM fichas_clinicas f
        LEFT JOIN profesionales p ON f.id_profesional = p.id_profesional
        LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
        WHERE f.id_mascota = :id_mascota
        ORDER BY f.fecha_atencion DESC
    ");
    $stmtConsultas->execute([':id_mascota' => $idMascota]);
    $consultas = $stmtConsultas->fetchAll();

    // 6. Obtener Tratamientos
    $stmtTratamientos = $db->prepare("
        SELECT 
            t.id_tratamiento,
            t.titulo,
            t.descripcion,
            DATE_FORMAT(t.fecha_inicio, '%d/%m/%Y') AS fecha_inicio,
            DATE_FORMAT(t.fecha_termino, '%d/%m/%Y') AS fecha_termino,
            t.estado,
            t.progreso_porcentaje,
            COALESCE(CONCAT('Dr(a). ', u.nombre, ' ', u.apellido), 'Equipo Veterinario Pet Land') AS profesional
        FROM tratamientos t
        LEFT JOIN profesionales p ON t.id_profesional = p.id_profesional
        LEFT JOIN usuarios u ON p.id_usuario = u.id_usuario
        WHERE t.id_mascota = :id_mascota
        ORDER BY t.fecha_inicio DESC
    ");
    $stmtTratamientos->execute([':id_mascota' => $idMascota]);
    $tratamientos = $stmtTratamientos->fetchAll();

    // 7. Determinar última consulta
    $ultimaConsulta = !empty($consultas) ? $consultas[0]['fecha_atencion'] : 'Sin atenciones registradas';

    echo json_encode([
        'success' => true,
        'data' => [
            'mascota'          => $mascota,
            'nombre_tutor'     => $tutorData['nombre_tutor'],
            'ultima_consulta'  => $ultimaConsulta,
            'vacunas'          => $vacunas,
            'consultas'        => $consultas,
            'tratamientos'     => $tratamientos
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log("[PetLand Ficha Error]: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno al consultar la ficha clínica. Por favor intenta nuevamente.'
    ], JSON_UNESCAPED_UNICODE);
}
