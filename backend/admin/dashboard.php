<?php
declare(strict_types=1);

/**
 * Pet Land — Dashboard Administrativo (RF-11)
 * Base de Datos Oficial: pet_land
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../config/database.php';

// ── 1. VALIDACIÓN DE SESIÓN Y CONTROL RBAC ──────────────────────────────────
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

// ── 2. VALIDACIÓN ESTRICTA DEL PARÁMETRO DE PERÍODO ────────────────────────
$periodosValidos = ['hoy', 'semana', 'mes', 'total'];
$periodoParam = isset($_GET['periodo']) ? trim(strtolower((string)$_GET['periodo'])) : 'hoy';

if (!in_array($periodoParam, $periodosValidos, true)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Parámetro de período inválido. Valores permitidos: hoy, semana, mes, total.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $db = getDB();

    // Construir condición de fecha según período
    switch ($periodoParam) {
        case 'hoy':
            $whereCitas = "c.fecha_cita = CURDATE()";
            $periodoLabel = "Hoy";
            break;
        case 'semana':
            $whereCitas = "c.fecha_cita >= DATE_SUB(CURDATE(), INTERVAL 6 DAY) AND c.fecha_cita <= CURDATE()";
            $periodoLabel = "Últimos 7 días";
            break;
        case 'mes':
            $whereCitas = "c.fecha_cita >= DATE_SUB(CURDATE(), INTERVAL 29 DAY) AND c.fecha_cita <= CURDATE()";
            $periodoLabel = "Este mes";
            break;
        case 'total':
        default:
            $whereCitas = "1=1";
            $periodoLabel = "Histórico total";
            break;
    }

    // ── 3. INDICADORES GLOBALES Y DEL PERÍODO (CONSULTAS REALES MYSQL) ──────
    $citasPeriodo         = (int) $db->query("SELECT COUNT(*) FROM citas c WHERE {$whereCitas}")->fetchColumn();
    $citasHoy             = (int) $db->query("SELECT COUNT(*) FROM citas WHERE fecha_cita = CURDATE()")->fetchColumn();
    $citasPendientes      = (int) $db->query("SELECT COUNT(*) FROM citas WHERE estado = 'Pendiente'")->fetchColumn();
    $totalClientes        = (int) $db->query("SELECT COUNT(*) FROM clientes")->fetchColumn();
    $totalMascotas        = (int) $db->query("SELECT COUNT(*) FROM mascotas WHERE estado = 'activo'")->fetchColumn();
    $profesionalesActivos = (int) $db->query("SELECT COUNT(*) FROM profesionales WHERE estado = 'activo'")->fetchColumn();
    $totalUsuarios        = (int) $db->query("SELECT COUNT(*) FROM usuarios WHERE estado = 'activo'")->fetchColumn();
    $totalServicios       = (int) $db->query("SELECT COUNT(*) FROM servicios WHERE estado = 'activo'")->fetchColumn();
    $totalCitasHistoricas = (int) $db->query("SELECT COUNT(*) FROM citas")->fetchColumn();

    // Ingresos reales del período (solo citas Completadas según reglas del sistema)
    $ingresosPeriodoRaw = (float) $db->query("
        SELECT COALESCE(SUM(s.precio), 0)
        FROM citas c
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.estado = 'Completada' AND {$whereCitas}
    ")->fetchColumn();

    $ingresosTotalHistorico = (float) $db->query("
        SELECT COALESCE(SUM(s.precio), 0)
        FROM citas c
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.estado = 'Completada'
    ")->fetchColumn();

    $ingresosPeriodoFmt = '$' . number_format($ingresosPeriodoRaw, 0, ',', '.');
    $ingresosTotalFmt   = '$' . number_format($ingresosTotalHistorico, 0, ',', '.');

    // ── 4. DISTRIBUCIÓN DE CITAS POR ESTADO (DONUT DATA) ────────────────────
    $stmtEstados = $db->query("
        SELECT c.estado, COUNT(*) as cantidad
        FROM citas c
        WHERE {$whereCitas}
        GROUP BY c.estado
    ");
    $estadosRaw = $stmtEstados->fetchAll(PDO::FETCH_KEY_PAIR);

    // Mapeo canónico de los 5 estados con paleta corporativa Pet Land
    $estadosCanonicos = [
        'Completada'   => ['color' => '#65745A', 'label' => 'Completadas',   'orden' => 1], // Koke Green
        'Confirmada'   => ['color' => '#2C4A6F', 'label' => 'Confirmadas',   'orden' => 2], // AI Indigo
        'Pendiente'    => ['color' => '#B28A4A', 'label' => 'Pendientes',    'orden' => 3], // Kin Gold
        'Cancelada'    => ['color' => '#C63C32', 'label' => 'Canceladas',    'orden' => 4], // Vermilion
        'Reprogramada' => ['color' => '#3D3A35', 'label' => 'Reprogramadas', 'orden' => 5]  // Sumi Light
    ];

    $distribucionEstados = [];
    foreach ($estadosCanonicos as $estadoKey => $meta) {
        $cant = isset($estadosRaw[$estadoKey]) ? (int)$estadosRaw[$estadoKey] : 0;
        $pct = $citasPeriodo > 0 ? round(($cant / $citasPeriodo) * 100, 1) : 0.0;
        $distribucionEstados[] = [
            'estado'     => $estadoKey,
            'label'      => $meta['label'],
            'cantidad'   => $cant,
            'porcentaje' => $pct,
            'color'      => $meta['color']
        ];
    }

    // ── 5. SERVICIOS MÁS SOLICITADOS (TOP 5 BARRAS) ─────────────────────────
    $stmtServicios = $db->query("
        SELECT
            s.id_servicio,
            s.nombre_servicio,
            COUNT(c.id_cita) AS total_citas,
            COALESCE(SUM(CASE WHEN c.estado = 'Completada' THEN s.precio ELSE 0 END), 0) AS total_ingresos
        FROM citas c
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE {$whereCitas}
        GROUP BY s.id_servicio, s.nombre_servicio
        ORDER BY total_citas DESC, s.nombre_servicio ASC
        LIMIT 5
    ");
    $topServiciosRaw = $stmtServicios->fetchAll(PDO::FETCH_ASSOC);

    $maxCitasServicio = 0;
    foreach ($topServiciosRaw as $row) {
        if ((int)$row['total_citas'] > $maxCitasServicio) {
            $maxCitasServicio = (int)$row['total_citas'];
        }
    }

    $topServicios = [];
    foreach ($topServiciosRaw as $s) {
        $cantSrv = (int)$s['total_citas'];
        $pctGlobal = $citasPeriodo > 0 ? round(($cantSrv / $citasPeriodo) * 100, 1) : 0.0;
        $pctRelativo = $maxCitasServicio > 0 ? round(($cantSrv / $maxCitasServicio) * 100, 1) : 0.0;
        $topServicios[] = [
            'id_servicio'          => (int)$s['id_servicio'],
            'nombre_servicio'      => (string)$s['nombre_servicio'],
            'total_citas'          => $cantSrv,
            'total_ingresos'       => (float)$s['total_ingresos'],
            'ingresos_formateados' => '$' . number_format((float)$s['total_ingresos'], 0, ',', '.'),
            'porcentaje'           => $pctGlobal,
            'porcentaje_relativo'  => $pctRelativo
        ];
    }

    // ── 6. ACTIVIDAD Y CARGA DEL EQUIPO MÉDICO (PROFESIONALES) ──────────────
    $stmtProfs = $db->query("
        SELECT
            p.id_profesional,
            CONCAT(u.nombre, ' ', u.apellido) AS nombre_profesional,
            p.especialidad,
            COUNT(c.id_cita) AS total_citas,
            SUM(CASE WHEN c.estado = 'Completada' THEN 1 ELSE 0 END) AS citas_completadas
        FROM profesionales p
        INNER JOIN usuarios u ON p.id_usuario = u.id_usuario
        LEFT JOIN citas c ON p.id_profesional = c.id_profesional AND ({$whereCitas})
        WHERE p.estado = 'activo'
        GROUP BY p.id_profesional, u.nombre, u.apellido, p.especialidad
        ORDER BY total_citas DESC, citas_completadas DESC, nombre_profesional ASC
    ");
    $actividadProfesionales = [];
    foreach ($stmtProfs->fetchAll(PDO::FETCH_ASSOC) as $profRow) {
        $actividadProfesionales[] = [
            'id_profesional'     => (int)$profRow['id_profesional'],
            'nombre_profesional' => (string)$profRow['nombre_profesional'],
            'especialidad'       => (string)$profRow['especialidad'],
            'total_citas'        => (int)$profRow['total_citas'],
            'citas_completadas'  => (int)$profRow['citas_completadas']
        ];
    }

    // ── 7. AGENDA DE HOY (fecha_cita = CURDATE()) ───────────────────────────
    $stmtCitasHoy = $db->query("
        SELECT
            c.id_cita,
            c.id_cliente,
            c.id_mascota,
            c.id_profesional,
            c.id_servicio,
            c.fecha_cita,
            DATE_FORMAT(c.hora_cita, '%H:%i') AS hora,
            c.hora_cita,
            c.motivo,
            c.estado,
            c.observaciones,
            m.nombre AS nombre_mascota,
            m.nombre AS mascota,
            m.especie,
            m.raza,
            m.foto_url,
            CONCAT(u.nombre, ' ', u.apellido) AS nombre_cliente,
            CONCAT(u.nombre, ' ', u.apellido) AS cliente,
            COALESCE(NULLIF(TRIM(CONCAT(v.nombre, ' ', v.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad) AS nombre_profesional,
            COALESCE(NULLIF(TRIM(CONCAT(v.nombre, ' ', v.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad) AS profesional,
            s.nombre_servicio,
            s.nombre_servicio AS servicio,
            s.precio
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
        LEFT JOIN usuarios v ON p.id_usuario = v.id_usuario
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.fecha_cita = CURDATE()
        ORDER BY c.hora_cita ASC
    ");
    $citasHoyList = $stmtCitasHoy->fetchAll(PDO::FETCH_ASSOC);

    // ── 8. PRÓXIMAS CITAS FUTURAS ───────────────────────────────────────────
    $stmtProximas = $db->query("
        SELECT
            c.id_cita,
            c.id_cliente,
            c.id_mascota,
            c.id_profesional,
            c.id_servicio,
            c.fecha_cita,
            DATE_FORMAT(c.hora_cita, '%H:%i') AS hora,
            c.hora_cita,
            c.motivo,
            c.estado,
            c.observaciones,
            m.nombre AS nombre_mascota,
            m.nombre AS mascota,
            m.especie,
            m.raza,
            m.foto_url,
            CONCAT(u.nombre, ' ', u.apellido) AS nombre_cliente,
            CONCAT(u.nombre, ' ', u.apellido) AS cliente,
            COALESCE(NULLIF(TRIM(CONCAT(v.nombre, ' ', v.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad) AS nombre_profesional,
            COALESCE(NULLIF(TRIM(CONCAT(v.nombre, ' ', v.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad) AS profesional,
            s.nombre_servicio,
            s.nombre_servicio AS servicio,
            s.precio
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
        LEFT JOIN usuarios v ON p.id_usuario = v.id_usuario
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE (c.fecha_cita > CURDATE() OR (c.fecha_cita = CURDATE() AND c.hora_cita >= CURTIME()))
          AND c.estado NOT IN ('Completada', 'Cancelada')
        ORDER BY c.fecha_cita ASC, c.hora_cita ASC
        LIMIT 10
    ");
    $proximasCitas = $stmtProximas->fetchAll(PDO::FETCH_ASSOC);

    // ── 9. ACTIVIDAD RECIENTE DEL SISTEMA ───────────────────────────────────
    $stmtActividad = $db->query("
        SELECT
            c.id_cita,
            c.estado,
            m.nombre AS mascota,
            CONCAT(u.nombre, ' ', u.apellido) AS cliente,
            COALESCE(NULLIF(TRIM(CONCAT(v.nombre, ' ', v.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad) AS profesional,
            s.nombre_servicio AS servicio,
            CONCAT('Cita ', c.estado, ': ', m.nombre, ' (', s.nombre_servicio, ') con ', COALESCE(NULLIF(TRIM(CONCAT(v.nombre, ' ', v.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad)) AS texto,
            DATE_FORMAT(c.fecha_creacion, '%d/%m/%Y %H:%i') AS fecha,
            c.fecha_creacion,
            CASE c.estado
                WHEN 'Completada' THEN 'teal'
                WHEN 'Confirmada' THEN 'blue'
                WHEN 'Pendiente' THEN 'amber'
                WHEN 'Reprogramada' THEN 'purple'
                ELSE 'red'
            END AS icon
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
        LEFT JOIN usuarios v ON p.id_usuario = v.id_usuario
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        ORDER BY c.fecha_creacion DESC
        LIMIT 6
    ");
    $actividad = $stmtActividad->fetchAll(PDO::FETCH_ASSOC);

    // ── 10. RESPUESTA JSON ESTRUCTURADA Y COMPLETA ──────────────────────────
    echo json_encode([
        'success' => true,
        'message' => 'Dashboard cargado correctamente desde pet_land.',
        'data' => [
            'periodo'       => $periodoParam,
            'periodo_label' => $periodoLabel,
            'kpis' => [
                'citas_periodo'         => $citasPeriodo,
                'ingresos_periodo'      => $ingresosPeriodoRaw,
                'ingresos_formateados'  => $ingresosPeriodoFmt,
                'total_pacientes'       => $totalMascotas,
                'profesionales_activos' => $profesionalesActivos,
                'citas_hoy'             => $citasHoy,
                'citas_pendientes'      => $citasPendientes,
                'total_clientes'        => $totalClientes,
                'total_usuarios'        => $totalUsuarios,
                'total_servicios'       => $totalServicios,
                'total_citas'           => $totalCitasHistoricas
            ],
            'distribucion_estados'   => $distribucionEstados,
            'top_servicios'          => $topServicios,
            'actividad_profesionales'=> $actividadProfesionales,
            'citas'                  => $citasHoyList,
            'citasHoyList'           => $citasHoyList,
            'proximas_citas'         => $proximasCitas,
            'actividad'              => $actividad,
            // Claves de retrocompatibilidad exacta:
            'stats' => [
                'citasHoy'             => $citasHoy,
                'citasPendientes'      => $citasPendientes,
                'totalClientes'        => $totalClientes,
                'totalMascotas'        => $totalMascotas,
                'profesionalesActivos' => $profesionalesActivos,
                'totalUsuarios'        => $totalUsuarios,
                'totalServicios'       => $totalServicios,
                'ingresosPeriodo'      => $ingresosPeriodoFmt,
                'citasPeriodo'         => $citasPeriodo
            ],
            'estadisticas' => [
                'usuarios'             => $totalUsuarios,
                'clientes'             => $totalClientes,
                'profesionales'        => $profesionalesActivos,
                'mascotas'             => $totalMascotas,
                'citas'                => $totalCitasHistoricas,
                'servicios'            => $totalServicios,
                'citas_hoy'            => $citasHoy,
                'citas_pendientes'     => $citasPendientes,
                'citas_periodo'        => $citasPeriodo
            ]
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Admin Error - Dashboard] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}