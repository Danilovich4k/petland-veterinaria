<?php
declare(strict_types=1);

/**
 * Pet Land — API de Reportes y Estadísticas Administrativas (RF-11)
 * Módulo de Gestión Administrativa Oficial
 * 
 * Cumple con el Requerimiento Funcional RF-11:
 * - Resumen General (total citas, por estado, total clientes, total mascotas)
 * - Asistencia y Cancelaciones (totales y porcentajes reales)
 * - Servicios más solicitados (orden descendente por volumen)
 * - Actividad de Profesionales (total citas, completadas, canceladas)
 * - Filtros por rango de fechas (fecha_desde, fecha_hasta)
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../config/database.php';

// ── 1. VALIDACIÓN DE AUTENTICACIÓN Y CONTROL RBAC (ROL 1 = ADMINISTRADOR) ──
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

// ── 2. VALIDACIÓN Y SANITIZACIÓN DE PARÁMETROS DE FILTRADO POR FECHA ──────
$fechaDesdeRaw = isset($_GET['fecha_desde']) ? trim((string)$_GET['fecha_desde']) : '';
$fechaHastaRaw = isset($_GET['fecha_hasta']) ? trim((string)$_GET['fecha_hasta']) : '';

$fechaDesde = null;
$fechaHasta = null;

$regexFecha = '/^\d{4}-\d{2}-\d{2}$/';

if ($fechaDesdeRaw !== '') {
    if (preg_match($regexFecha, $fechaDesdeRaw)) {
        $partes = explode('-', $fechaDesdeRaw);
        if (checkdate((int)$partes[1], (int)$partes[2], (int)$partes[0])) {
            $fechaDesde = $fechaDesdeRaw;
        }
    }
}

if ($fechaHastaRaw !== '') {
    if (preg_match($regexFecha, $fechaHastaRaw)) {
        $partes = explode('-', $fechaHastaRaw);
        if (checkdate((int)$partes[1], (int)$partes[2], (int)$partes[0])) {
            $fechaHasta = $fechaHastaRaw;
        }
    }
}

// Si se ingresaron ambas fechas y 'desde' es posterior a 'hasta', invertirlas lógicamente
if ($fechaDesde !== null && $fechaHasta !== null && $fechaDesde > $fechaHasta) {
    $temp = $fechaDesde;
    $fechaDesde = $fechaHasta;
    $fechaHasta = $temp;
}

try {
    $db = getDB();

    // ── 3. CONSTRUCCIÓN DE CONDICIONES WHERE SEGURAS PARA CITAS ───────────────
    $whereCitas = "1=1";
    $paramsCitas = [];

    if ($fechaDesde !== null && $fechaHasta !== null) {
        $whereCitas .= " AND c.fecha_cita >= :fecha_desde AND c.fecha_cita <= :fecha_hasta";
        $paramsCitas[':fecha_desde'] = $fechaDesde;
        $paramsCitas[':fecha_hasta'] = $fechaHasta;
    } elseif ($fechaDesde !== null) {
        $whereCitas .= " AND c.fecha_cita >= :fecha_desde";
        $paramsCitas[':fecha_desde'] = $fechaDesde;
    } elseif ($fechaHasta !== null) {
        $whereCitas .= " AND c.fecha_cita <= :fecha_hasta";
        $paramsCitas[':fecha_hasta'] = $fechaHasta;
    }

    // ── 4. RESUMEN GENERAL (RF-11 REQUERIMIENTO 1) ───────────────────────────
    // 4.1 Citas en el período filtrado
    $sqlCitasResumen = "
        SELECT
            COUNT(*) AS total_citas,
            SUM(CASE WHEN c.estado = 'Pendiente' OR LOWER(c.estado) = 'pendiente' THEN 1 ELSE 0 END) AS citas_pendientes,
            SUM(CASE WHEN c.estado = 'Confirmada' OR LOWER(c.estado) = 'confirmada' THEN 1 ELSE 0 END) AS citas_confirmadas,
            SUM(CASE WHEN c.estado IN ('En atención', 'En atencion') OR LOWER(c.estado) IN ('en atención', 'en atencion') THEN 1 ELSE 0 END) AS citas_en_atencion,
            SUM(CASE WHEN c.estado = 'Completada' OR LOWER(c.estado) = 'completada' THEN 1 ELSE 0 END) AS citas_completadas,
            SUM(CASE WHEN c.estado = 'Cancelada' OR LOWER(c.estado) = 'cancelada' THEN 1 ELSE 0 END) AS citas_canceladas,
            SUM(CASE WHEN c.estado = 'Reprogramada' OR LOWER(c.estado) = 'reprogramada' THEN 1 ELSE 0 END) AS citas_reprogramadas
        FROM citas c
        WHERE {$whereCitas}
    ";
    $stmtResumen = $db->prepare($sqlCitasResumen);
    $stmtResumen->execute($paramsCitas);
    $resumenCitas = $stmtResumen->fetch(PDO::FETCH_ASSOC) ?: [];

    $totalCitas       = (int)($resumenCitas['total_citas'] ?? 0);
    $citasPendientes  = (int)($resumenCitas['citas_pendientes'] ?? 0);
    $citasConfirmadas = (int)($resumenCitas['citas_confirmadas'] ?? 0);
    $citasEnAtencion  = (int)($resumenCitas['citas_en_atencion'] ?? 0);
    $citasCompletadas = (int)($resumenCitas['citas_completadas'] ?? 0);
    $citasCanceladas  = (int)($resumenCitas['citas_canceladas'] ?? 0);
    $citasReprogramadas = (int)($resumenCitas['citas_reprogramadas'] ?? 0);

    // 4.2 Totales globales de clientes y mascotas registrados
    $stmtClientes = $db->query("SELECT COUNT(*) FROM clientes");
    $totalClientes = (int)$stmtClientes->fetchColumn();

    $stmtMascotas = $db->query("SELECT COUNT(*) FROM mascotas");
    $totalMascotas = (int)$stmtMascotas->fetchColumn();

    // ── 5. ASISTENCIA Y CANCELACIONES (RF-11 REQUERIMIENTO 2) ─────────────────
    // Cálculo seguro de tasas porcentuales sin división por cero
    $porcentajeAsistencia = $totalCitas > 0 ? round(($citasCompletadas / $totalCitas) * 100, 1) : 0.0;
    $porcentajeCancelacion = $totalCitas > 0 ? round(($citasCanceladas / $totalCitas) * 100, 1) : 0.0;
    $porcentajePendientes  = $totalCitas > 0 ? round(($citasPendientes / $totalCitas) * 100, 1) : 0.0;
    $porcentajeConfirmadas = $totalCitas > 0 ? round(($citasConfirmadas / $totalCitas) * 100, 1) : 0.0;

    // Estimación de ingresos por servicios completados en el período
    $sqlIngresos = "
        SELECT COALESCE(SUM(s.precio), 0)
        FROM citas c
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE (c.estado = 'Completada' OR LOWER(c.estado) = 'completada') AND {$whereCitas}
    ";
    $stmtIngresos = $db->prepare($sqlIngresos);
    $stmtIngresos->execute($paramsCitas);
    $totalIngresosCompletados = (float)$stmtIngresos->fetchColumn();

    // ── 6. SERVICIOS MÁS SOLICITADOS (RF-11 REQUERIMIENTO 3) ──────────────────
    // Listado completo ordenado descendentemente por cantidad de citas
    $sqlServicios = "
        SELECT
            s.id_servicio,
            s.nombre_servicio,
            s.precio,
            s.duracion_minutos,
            s.estado AS estado_servicio,
            COUNT(c.id_cita) AS cantidad_citas,
            SUM(CASE WHEN c.estado = 'Completada' OR LOWER(c.estado) = 'completada' THEN 1 ELSE 0 END) AS citas_completadas,
            COALESCE(SUM(CASE WHEN c.estado = 'Completada' OR LOWER(c.estado) = 'completada' THEN s.precio ELSE 0 END), 0) AS ingresos_generados
        FROM servicios s
        LEFT JOIN citas c ON s.id_servicio = c.id_servicio AND ({$whereCitas})
        GROUP BY s.id_servicio, s.nombre_servicio, s.precio, s.duracion_minutos, s.estado
        ORDER BY cantidad_citas DESC, s.nombre_servicio ASC
    ";
    $stmtServicios = $db->prepare($sqlServicios);
    $stmtServicios->execute($paramsCitas);
    $serviciosListRaw = $stmtServicios->fetchAll(PDO::FETCH_ASSOC);

    $serviciosMasSolicitados = [];
    foreach ($serviciosListRaw as $sRow) {
        $cant = (int)$sRow['cantidad_citas'];
        $pct = $totalCitas > 0 ? round(($cant / $totalCitas) * 100, 1) : 0.0;
        $serviciosMasSolicitados[] = [
            'id_servicio'          => (int)$sRow['id_servicio'],
            'nombre_servicio'      => (string)$sRow['nombre_servicio'],
            'precio'               => (float)$sRow['precio'],
            'duracion_minutos'     => (int)$sRow['duracion_minutos'],
            'estado'               => (string)$sRow['estado_servicio'],
            'cantidad_citas'       => $cant,
            'citas_completadas'    => (int)$sRow['citas_completadas'],
            'ingresos_generados'   => (float)$sRow['ingresos_generados'],
            'porcentaje_del_total' => $pct
        ];
    }

    // ── 7. ACTIVIDAD DE PROFESIONALES (RF-11 REQUERIMIENTO 4) ────────────────
    // Nombre del profesional, total de citas, citas completadas, citas canceladas
    $sqlProfesionales = "
        SELECT
            p.id_profesional,
            CONCAT(u.nombre, ' ', u.apellido) AS nombre_profesional,
            u.email AS email_profesional,
            u.telefono AS telefono_profesional,
            p.especialidad,
            p.nro_colegiatura,
            p.estado AS estado_profesional,
            COUNT(c.id_cita) AS total_citas,
            SUM(CASE WHEN c.estado = 'Completada' OR LOWER(c.estado) = 'completada' THEN 1 ELSE 0 END) AS citas_completadas,
            SUM(CASE WHEN c.estado = 'Cancelada' OR LOWER(c.estado) = 'cancelada' THEN 1 ELSE 0 END) AS citas_canceladas,
            SUM(CASE WHEN c.estado = 'Confirmada' OR LOWER(c.estado) = 'confirmada' THEN 1 ELSE 0 END) AS citas_confirmadas,
            SUM(CASE WHEN c.estado = 'Pendiente' OR LOWER(c.estado) = 'pendiente' THEN 1 ELSE 0 END) AS citas_pendientes
        FROM profesionales p
        INNER JOIN usuarios u ON p.id_usuario = u.id_usuario
        LEFT JOIN citas c ON p.id_profesional = c.id_profesional AND ({$whereCitas})
        GROUP BY p.id_profesional, u.nombre, u.apellido, u.email, u.telefono, p.especialidad, p.nro_colegiatura, p.estado
        ORDER BY total_citas DESC, citas_completadas DESC, nombre_profesional ASC
    ";
    $stmtProfs = $db->prepare($sqlProfesionales);
    $stmtProfs->execute($paramsCitas);
    $profsListRaw = $stmtProfs->fetchAll(PDO::FETCH_ASSOC);

    $actividadProfesionales = [];
    foreach ($profsListRaw as $pRow) {
        $totalP = (int)$pRow['total_citas'];
        $compP  = (int)$pRow['citas_completadas'];
        $cancP  = (int)$pRow['citas_canceladas'];
        $tasaCumplimientoP = $totalP > 0 ? round(($compP / $totalP) * 100, 1) : 0.0;

        $actividadProfesionales[] = [
            'id_profesional'      => (int)$pRow['id_profesional'],
            'nombre_profesional'  => (string)$pRow['nombre_profesional'],
            'email'               => (string)$pRow['email_profesional'],
            'telefono'            => (string)$pRow['telefono_profesional'],
            'especialidad'        => (string)$pRow['especialidad'],
            'nro_colegiatura'     => (string)($pRow['nro_colegiatura'] ?? ''),
            'estado'              => (string)$pRow['estado_profesional'],
            'total_citas'         => $totalP,
            'citas_completadas'   => $compP,
            'citas_canceladas'    => $cancP,
            'citas_confirmadas'   => (int)$pRow['citas_confirmadas'],
            'citas_pendientes'    => (int)$pRow['citas_pendientes'],
            'tasa_cumplimiento'   => $tasaCumplimientoP
        ];
    }

    // ── 8. RESPUESTA JSON CONSOLIDADA ─────────────────────────────────────────
    $resumenGeneral = [
        'total_citas'               => $totalCitas,
        'citas_pendientes'          => $citasPendientes,
        'citas_confirmadas'         => $citasConfirmadas,
        'citas_en_atencion'         => $citasEnAtencion,
        'citas_completadas'         => $citasCompletadas,
        'citas_canceladas'          => $citasCanceladas,
        'citas_reprogramadas'       => $citasReprogramadas,
        'total_clientes'            => $totalClientes,
        'total_mascotas'            => $totalMascotas,
        'total_ingresos_estimados'  => $totalIngresosCompletados
    ];

    $asistenciaCancelaciones = [
        'citas_completadas'     => $citasCompletadas,
        'citas_canceladas'      => $citasCanceladas,
        'porcentaje_asistencia' => $porcentajeAsistencia,
        'porcentaje_cancelacion'=> $porcentajeCancelacion,
        'porcentaje_pendientes' => $porcentajePendientes,
        'porcentaje_confirmadas'=> $porcentajeConfirmadas
    ];

    echo json_encode([
        'success' => true,
        'message' => 'Reportes y estadísticas generados correctamente.',
        'data' => [
            'filtros' => [
                'fecha_desde'      => $fechaDesde,
                'fecha_hasta'      => $fechaHasta,
                'filtrado_activo'  => ($fechaDesde !== null || $fechaHasta !== null)
            ],
            'resumen_general'           => $resumenGeneral,
            'resumen'                   => $resumenGeneral,
            'kpis'                      => $resumenGeneral,
            'asistencia_cancelaciones'  => $asistenciaCancelaciones,
            'asistencia'                => $asistenciaCancelaciones,
            'servicios_mas_solicitados' => $serviciosMasSolicitados,
            'servicios'                 => $serviciosMasSolicitados,
            'actividad_profesionales'   => $actividadProfesionales,
            'profesionales'             => $actividadProfesionales
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Admin Reportes Error] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'No fue posible generar el reporte administrativo. Por favor intente más tarde.'
    ], JSON_UNESCAPED_UNICODE);
}
