<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Reportes y Balance Operativo (Fase 12.3)
 * Módulo: Recepción / Reportes y Estadísticas
 * 
 * Endpoints:
 * 1. GET /backend/recepcion/reportes.php?periodo={hoy|semana|mes|anio|historico|personalizado}&fecha_desde=YYYY-MM-DD&fecha_hasta=YYYY-MM-DD
 *    -> Retorna JSON consolidado con KPIs, distribución de citas por estado,
 *       balance de medios de pago y prestaciones clínicas reales filtradas por fecha.
 * 
 * 2. GET /backend/recepcion/reportes.php?accion=exportar_csv&periodo=...&fecha_desde=...&fecha_hasta=...
 *    -> Genera y descarga un archivo CSV compatible con RFC 4180 y codificación UTF-8 BOM,
 *       con membrete que incluye el período consultado y protección anti CSV Formula Injection.
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
require_once __DIR__ . '/../config/database.php';

// 1. Validar autenticación de sesión activa
if (!estaAutenticado()) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'No autenticado. Por favor inicia sesión.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 2. Control de Acceso RBAC: Recepcionista (id_rol = 2) o Administrador (id_rol = 1)
$idRol = obtenerIdRol();
if ($idRol !== 2 && $idRol !== 1) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso denegado. Se requiere rol de Recepcionista o Administrador.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Valida si una cadena cumple formato YYYY-MM-DD y corresponde a una fecha real del calendario
 */
function esFechaValida(string $fecha): bool {
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)) {
        return false;
    }
    $partes = explode('-', $fecha);
    $y = (int)$partes[0];
    $m = (int)$partes[1];
    $d = (int)$partes[2];
    return checkdate($m, $d, $y);
}

/**
 * Distribución proporcional exacta al 100% mediante Método de Restos Mayores (Hamilton)
 */
function calcularPorcentajes100(array $conteos, int $total): array {
    if ($total <= 0) {
        $res = [];
        foreach ($conteos as $k => $v) {
            $res[$k] = 0;
        }
        return $res;
    }

    $ints = [];
    $remainders = [];
    $sumInts = 0;

    foreach ($conteos as $k => $c) {
        $val = max(0, (int)$c);
        $floatVal = ($val / $total) * 100.0;
        $floorVal = (int)floor($floatVal);
        $ints[$k] = $floorVal;
        $remainders[$k] = $floatVal - $floorVal;
        $sumInts += $floorVal;
    }

    $diff = 100 - $sumInts;
    if ($diff > 0) {
        arsort($remainders);
        foreach (array_keys($remainders) as $k) {
            if ($diff <= 0) {
                break;
            }
            $ints[$k]++;
            $diff--;
        }
    }

    return $ints;
}

/**
 * Sanitiza valores para exportación CSV cumpliendo RFC 4180 y evitando ejecución de fórmulas
 */
function sanitizarCeldaCsv(mixed $valor): string {
    $str = trim((string)$valor);

    // Protección anti CSV Formula Injection: si comienza con carácter de fórmula, anteponer apóstrofe
    if (isset($str[0]) && in_array($str[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
        $str = "'" . $str;
    }

    // Escapar comillas dobles duplicándolas según RFC 4180
    $str = str_replace('"', '""', $str);

    return '"' . $str . '"';
}

// ── 3. GESTIÓN Y VALIDACIÓN DE FILTROS TEMPORALES ───────────────────────────
$periodoClave = isset($_GET['periodo']) ? strtolower(trim((string)$_GET['periodo'])) : 'mes';
if ($periodoClave === '') {
    $periodoClave = 'mes';
}

$periodosValidos = ['hoy', 'semana', 'mes', 'anio', 'historico', 'personalizado'];
if (!in_array($periodoClave, $periodosValidos, true)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Período no válido. Las opciones permitidas son: ' . implode(', ', $periodosValidos) . '.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$fechaDesde = null;
$fechaHasta = null;
$etiquetaPeriodo = '';

switch ($periodoClave) {
    case 'hoy':
        $fechaDesde = date('Y-m-d');
        $fechaHasta = date('Y-m-d');
        $etiquetaPeriodo = 'Hoy (' . date('d/m/Y') . ')';
        break;

    case 'semana':
        // Lunes de la semana en curso a Domingo de la semana en curso (ISO-8601)
        $tsHoy = time();
        $diaSemana = (int)date('N', $tsHoy); // 1 = Lunes, 7 = Domingo
        $tsLunes = strtotime('-' . ($diaSemana - 1) . ' days', $tsHoy);
        $tsDomingo = strtotime('+' . (7 - $diaSemana) . ' days', $tsHoy);
        $fechaDesde = date('Y-m-d', $tsLunes);
        $fechaHasta = date('Y-m-d', $tsDomingo);
        $etiquetaPeriodo = 'Esta semana (' . date('d/m/Y', $tsLunes) . ' al ' . date('d/m/Y', $tsDomingo) . ')';
        break;

    case 'mes':
        $fechaDesde = date('Y-m-01');
        $fechaHasta = date('Y-m-t');
        $etiquetaPeriodo = 'Este mes (' . date('m/Y') . ')';
        break;

    case 'anio':
        $fechaDesde = date('Y-01-01');
        $fechaHasta = date('Y-12-31');
        $etiquetaPeriodo = 'Este año (' . date('Y') . ')';
        break;

    case 'historico':
        $fechaDesde = null;
        $fechaHasta = null;
        $etiquetaPeriodo = 'Histórico completo';
        break;

    case 'personalizado':
        $rawDesde = trim((string)($_GET['fecha_desde'] ?? ''));
        $rawHasta = trim((string)($_GET['fecha_hasta'] ?? ''));

        if ($rawDesde === '' || $rawHasta === '' || !esFechaValida($rawDesde) || !esFechaValida($rawHasta)) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Para rango personalizado se requieren fecha_desde y fecha_hasta en formato válido YYYY-MM-DD.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        if ($rawDesde > $rawHasta) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'La fecha inicial no puede ser posterior a la fecha final.'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $diffDias = (int)round((strtotime($rawHasta) - strtotime($rawDesde)) / 86400);
        if ($diffDias > 1825) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'El rango de fechas no puede exceder los 5 años (1825 días).'
            ], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $fechaDesde = $rawDesde;
        $fechaHasta = $rawHasta;
        $etiquetaPeriodo = 'Personalizado (' . date('d/m/Y', strtotime($fechaDesde)) . ' al ' . date('d/m/Y', strtotime($fechaHasta)) . ')';
        break;
}

try {
    $db = getDB();

    // Configuración de cláusulas SQL y parámetros según período
    if ($fechaDesde !== null && $fechaHasta !== null) {
        $sqlFiltroCitas        = " WHERE fecha_cita >= :desde AND fecha_cita <= :hasta";
        $sqlFiltroPagosPagados = " WHERE estado = 'Pagado' AND fecha_pago >= :desde AND fecha_pago <= :hasta";
        $sqlOnCitasServ        = " AND c.fecha_cita >= :desde AND c.fecha_cita <= :hasta";
        $paramsFechas          = [':desde' => $fechaDesde, ':hasta' => $fechaHasta];
    } else {
        $sqlFiltroCitas        = "";
        $sqlFiltroPagosPagados = " WHERE estado = 'Pagado'";
        $sqlOnCitasServ        = "";
        $paramsFechas          = [];
    }

    // ── 4.1 KPIs GLOBALES DE LA CLÍNICA ─────────────────────────────────────
    // Citas en el período
    $stmtCitas = $db->prepare("SELECT COUNT(*) FROM citas" . $sqlFiltroCitas);
    $stmtCitas->execute($paramsFechas);
    $totalCitas = (int)$stmtCitas->fetchColumn();

    // Clientes y Mascotas representan la base histórica total de la institución
    $stmtCli = $db->query("SELECT COUNT(*) FROM clientes");
    $totalClientes = (int)$stmtCli->fetchColumn();

    $stmtMasc = $db->query("SELECT COUNT(*) FROM mascotas");
    $totalMascotas = (int)$stmtMasc->fetchColumn();

    // Pagos recaudados en el período
    $stmtRec = $db->prepare("SELECT COALESCE(SUM(monto), 0) FROM pagos" . $sqlFiltroPagosPagados);
    $stmtRec->execute($paramsFechas);
    $totalRecaudado = (float)$stmtRec->fetchColumn();

    // Cobros pendientes: cálculo global institucional (homologado con backend/recepcion/pagos.php)
    $stmtPend = $db->prepare("SELECT COUNT(*) FROM pagos WHERE estado = :estado_pend");
    $stmtPend->execute([':estado_pend' => 'Pendiente']);
    $pagosPendientes = (int)$stmtPend->fetchColumn();

    // ── 4.2 DISTRIBUCIÓN COMPLETA DE ESTADOS DE CITAS ────────────────────────
    $stmtEstados = $db->prepare("SELECT estado, COUNT(*) as cantidad FROM citas" . $sqlFiltroCitas . " GROUP BY estado");
    $stmtEstados->execute($paramsFechas);
    $filasEstados = $stmtEstados->fetchAll();

    $conteoEstados = [
        'completadas'            => 0,
        'pendientes_confirmadas' => 0,
        'reprogramadas'          => 0,
        'canceladas'             => 0,
        'otros'                  => 0
    ];

    $detallePendientes = 0;
    $detalleConfirmadas = 0;

    foreach ($filasEstados as $fe) {
        $st = trim((string)($fe['estado'] ?? ''));
        $cnt = (int)$fe['cantidad'];

        switch ($st) {
            case 'Completada':
                $conteoEstados['completadas'] += $cnt;
                break;
            case 'Pendiente':
                $conteoEstados['pendientes_confirmadas'] += $cnt;
                $detallePendientes += $cnt;
                break;
            case 'Confirmada':
                $conteoEstados['pendientes_confirmadas'] += $cnt;
                $detalleConfirmadas += $cnt;
                break;
            case 'Reprogramada':
                $conteoEstados['reprogramadas'] += $cnt;
                break;
            case 'Cancelada':
                $conteoEstados['canceladas'] += $cnt;
                break;
            default:
                if (mb_strtolower($st, 'UTF-8') === 'en atención' || mb_strtolower($st, 'UTF-8') === 'en atencion') {
                    $conteoEstados['pendientes_confirmadas'] += $cnt;
                    $detallePendientes += $cnt;
                } else {
                    $conteoEstados['otros'] += $cnt;
                }
                break;
        }
    }

    $pctsCitas = calcularPorcentajes100($conteoEstados, $totalCitas);

    $distribucionCitas = [
        'total'                  => $totalCitas,
        'completadas'            => [
            'cantidad'   => $conteoEstados['completadas'],
            'porcentaje' => $pctsCitas['completadas']
        ],
        'pendientes_confirmadas' => [
            'cantidad'   => $conteoEstados['pendientes_confirmadas'],
            'porcentaje' => $pctsCitas['pendientes_confirmadas'],
            'detalle'    => [
                'pendientes'  => $detallePendientes,
                'confirmadas' => $detalleConfirmadas
            ]
        ],
        'reprogramadas'          => [
            'cantidad'   => $conteoEstados['reprogramadas'],
            'porcentaje' => $pctsCitas['reprogramadas']
        ],
        'canceladas'             => [
            'cantidad'   => $conteoEstados['canceladas'],
            'porcentaje' => $pctsCitas['canceladas']
        ],
        'otros'                  => [
            'cantidad'   => $conteoEstados['otros'],
            'porcentaje' => $pctsCitas['otros']
        ]
    ];

    // ── 4.3 BALANCE DE MEDIOS DE PAGO ───────────────────────────────────────
    $stmtMedios = $db->prepare("
        SELECT 
            CASE 
                WHEN LOWER(metodo_pago) LIKE '%tarjeta%' OR LOWER(metodo_pago) LIKE '%debito%' OR LOWER(metodo_pago) LIKE '%credito%' OR LOWER(metodo_pago) LIKE '%pos%' THEN 'tarjeta'
                WHEN LOWER(metodo_pago) LIKE '%transf%' OR LOWER(metodo_pago) LIKE '%banco%' OR LOWER(metodo_pago) LIKE '%electronica%' THEN 'transferencia'
                WHEN LOWER(metodo_pago) LIKE '%efectivo%' THEN 'efectivo'
                ELSE 'otros'
            END AS medio_norm,
            COALESCE(SUM(monto), 0) as total,
            COUNT(*) as cantidad
        FROM pagos
        " . $sqlFiltroPagosPagados . "
        GROUP BY medio_norm
    ");
    $stmtMedios->execute($paramsFechas);
    $filasMedios = $stmtMedios->fetchAll();

    $balanceMedios = [
        'tarjeta'       => ['total' => 0.0, 'cantidad' => 0],
        'transferencia' => ['total' => 0.0, 'cantidad' => 0],
        'efectivo'      => ['total' => 0.0, 'cantidad' => 0],
        'otros'         => ['total' => 0.0, 'cantidad' => 0]
    ];

    foreach ($filasMedios as $fm) {
        $m = $fm['medio_norm'];
        if (isset($balanceMedios[$m])) {
            $balanceMedios[$m]['total'] = (float)$fm['total'];
            $balanceMedios[$m]['cantidad'] = (int)$fm['cantidad'];
        }
    }

    $totalesPorMedio = [
        'tarjeta'       => (int)round($balanceMedios['tarjeta']['total']),
        'transferencia' => (int)round($balanceMedios['transferencia']['total']),
        'efectivo'      => (int)round($balanceMedios['efectivo']['total']),
        'otros'         => (int)round($balanceMedios['otros']['total'])
    ];
    $pctsMedios = calcularPorcentajes100($totalesPorMedio, (int)round($totalRecaudado));

    $mediosPago = [
        'total_pagado'  => $totalRecaudado,
        'tarjeta'       => [
            'nombre'     => 'Tarjeta Débito / Crédito',
            'total'      => $balanceMedios['tarjeta']['total'],
            'cantidad'   => $balanceMedios['tarjeta']['cantidad'],
            'porcentaje' => $pctsMedios['tarjeta']
        ],
        'transferencia' => [
            'nombre'     => 'Transferencia Electrónica',
            'total'      => $balanceMedios['transferencia']['total'],
            'cantidad'   => $balanceMedios['transferencia']['cantidad'],
            'porcentaje' => $pctsMedios['transferencia']
        ],
        'efectivo'      => [
            'nombre'     => 'Efectivo en Caja',
            'total'      => $balanceMedios['efectivo']['total'],
            'cantidad'   => $balanceMedios['efectivo']['cantidad'],
            'porcentaje' => $pctsMedios['efectivo']
        ],
        'otros'         => [
            'nombre'     => 'Otros Medios',
            'total'      => $balanceMedios['otros']['total'],
            'cantidad'   => $balanceMedios['otros']['cantidad'],
            'porcentaje' => $pctsMedios['otros']
        ]
    ];

    // ── 4.4 PRESTACIONES CLÍNICAS REALES DESDE CITAS Y SERVICIOS ───────────
    $stmtPrestaciones = $db->prepare("
        SELECT 
            s.id_servicio,
            s.nombre_servicio,
            s.precio,
            COUNT(c.id_cita) as total_citas
        FROM servicios s
        LEFT JOIN citas c ON s.id_servicio = c.id_servicio" . $sqlOnCitasServ . "
        WHERE s.estado = 'activo'
        GROUP BY s.id_servicio, s.nombre_servicio, s.precio
        HAVING total_citas > 0
        ORDER BY total_citas DESC, s.nombre_servicio ASC
        LIMIT 6
    ");
    $stmtPrestaciones->execute($paramsFechas);
    $filasPrestaciones = $stmtPrestaciones->fetchAll();

    $prestaciones = [];
    foreach ($filasPrestaciones as $fp) {
        $nombre = (string)$fp['nombre_servicio'];
        $icono = '🩺';
        if (stripos($nombre, 'vacun') !== false || stripos($nombre, 'desparasit') !== false) {
            $icono = '💉';
        } elseif (stripos($nombre, 'control') !== false || stripos($nombre, 'prevent') !== false) {
            $icono = '🛡️';
        } elseif (stripos($nombre, 'dermatol') !== false || stripos($nombre, 'piel') !== false) {
            $icono = '🔬';
        } elseif (stripos($nombre, 'esteriliz') !== false || stripos($nombre, 'cirug') !== false) {
            $icono = '🏥';
        } elseif (stripos($nombre, 'urgenc') !== false) {
            $icono = '🚨';
        } elseif (stripos($nombre, 'limpieza') !== false || stripos($nombre, 'dental') !== false) {
            $icono = '✨';
        }

        $prestaciones[] = [
            'id_servicio'     => (int)$fp['id_servicio'],
            'nombre_servicio' => $nombre,
            'precio'          => (float)$fp['precio'],
            'total_citas'     => (int)$fp['total_citas'],
            'icono'           => $icono
        ];
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 5. ACCIÓN: EXPORTAR CSV AUTÉNTICO (RFC 4180 + UTF-8 BOM) CON FILTROS
    // ══════════════════════════════════════════════════════════════════════════
    $accion = trim((string)($_GET['accion'] ?? ($_GET['format'] ?? '')));
    if ($accion === 'exportar_csv' || $accion === 'csv') {
        $fechaEmision = date('Y-m-d H:i:s');
        $nombreUsuario = trim(($_SESSION['nombre'] ?? '') . ' ' . ($_SESSION['apellido'] ?? ''));
        if (empty($nombreUsuario)) {
            $nombreUsuario = 'Personal de Recepción';
        }

        header('Content-Type: text/csv; charset=UTF-8');
        header('Content-Disposition: attachment; filename="reporte_operativo_petland_' . date('Ymd_His') . '.csv"');
        header('Pragma: no-cache');
        header('Expires: 0');

        // Emitir UTF-8 BOM para compatibilidad con Microsoft Excel
        echo "\xEF\xBB\xBF";

        $output = fopen('php://output', 'w');
        if ($output === false) {
            http_response_code(500);
            exit;
        }

        // Fila Encabezado Institucional
        fputs($output, sanitizarCeldaCsv("PET LAND — CLÍNICA VETERINARIA & HOSPITAL") . "\r\n");
        fputs($output, sanitizarCeldaCsv("REPORTE OPERATIVO Y BALANCE DE RECEPCIÓN") . "\r\n");
        if ($fechaDesde !== null && $fechaHasta !== null) {
            if ($periodoClave === 'personalizado') {
                fputs($output, sanitizarCeldaCsv("Período: Personalizado (desde " . $fechaDesde . " hasta " . $fechaHasta . ")") . "\r\n");
            } else {
                fputs($output, sanitizarCeldaCsv("Período: " . $etiquetaPeriodo . " (desde " . $fechaDesde . " hasta " . $fechaHasta . ")") . "\r\n");
            }
        } else {
            fputs($output, sanitizarCeldaCsv("Período: " . $etiquetaPeriodo . " (todos los registros históricos)") . "\r\n");
        }
        fputs($output, sanitizarCeldaCsv("Fecha de Emisión: " . $fechaEmision) . "," . sanitizarCeldaCsv("Generado por: " . $nombreUsuario) . "\r\n");
        fputs($output, "\r\n");

        // SECCIÓN 1: KPIs
        fputs($output, sanitizarCeldaCsv("1. INDICADORES CLAVE (KPIS)") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Indicador") . "," . sanitizarCeldaCsv("Valor") . "," . sanitizarCeldaCsv("Detalle") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Citas Registradas") . "," . sanitizarCeldaCsv((string)$totalCitas) . "," . sanitizarCeldaCsv("Citas en el período seleccionado") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Clientes Registrados") . "," . sanitizarCeldaCsv((string)$totalClientes) . "," . sanitizarCeldaCsv("Tutores en base de datos (acumulado)") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Pacientes / Mascotas") . "," . sanitizarCeldaCsv((string)$totalMascotas) . "," . sanitizarCeldaCsv("Mascotas registradas en clínica (acumulado)") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Total Recaudado") . "," . sanitizarCeldaCsv("$" . number_format($totalRecaudado, 0, ',', '.')) . "," . sanitizarCeldaCsv("Pagos confirmados en estado Pagado") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Pagos Pendientes") . "," . sanitizarCeldaCsv((string)$pagosPendientes) . "," . sanitizarCeldaCsv("Pendientes por regularizar · total global") . "\r\n");
        fputs($output, "\r\n");

        // SECCIÓN 2: DISTRIBUCIÓN DE CITAS
        fputs($output, sanitizarCeldaCsv("2. DISTRIBUCIÓN DE CITAS POR ESTADO") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Estado") . "," . sanitizarCeldaCsv("Cantidad") . "," . sanitizarCeldaCsv("Porcentaje") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Citas Completadas") . "," . sanitizarCeldaCsv((string)$conteoEstados['completadas']) . "," . sanitizarCeldaCsv($pctsCitas['completadas'] . "%") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Citas Pendientes / Confirmadas") . "," . sanitizarCeldaCsv((string)$conteoEstados['pendientes_confirmadas']) . "," . sanitizarCeldaCsv($pctsCitas['pendientes_confirmadas'] . "%") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Citas Reprogramadas") . "," . sanitizarCeldaCsv((string)$conteoEstados['reprogramadas']) . "," . sanitizarCeldaCsv($pctsCitas['reprogramadas'] . "%") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Citas Canceladas") . "," . sanitizarCeldaCsv((string)$conteoEstados['canceladas']) . "," . sanitizarCeldaCsv($pctsCitas['canceladas'] . "%") . "\r\n");
        if ($conteoEstados['otros'] > 0) {
            fputs($output, sanitizarCeldaCsv("Otros Estados") . "," . sanitizarCeldaCsv((string)$conteoEstados['otros']) . "," . sanitizarCeldaCsv($pctsCitas['otros'] . "%") . "\r\n");
        }
        fputs($output, sanitizarCeldaCsv("TOTAL CITAS") . "," . sanitizarCeldaCsv((string)$totalCitas) . "," . sanitizarCeldaCsv("100%") . "\r\n");
        fputs($output, "\r\n");

        // SECCIÓN 3: MEDIOS DE PAGO
        fputs($output, sanitizarCeldaCsv("3. BALANCE DE INGRESOS POR MEDIO DE PAGO") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Medio de Pago") . "," . sanitizarCeldaCsv("Total Recaudado") . "," . sanitizarCeldaCsv("Transacciones") . "," . sanitizarCeldaCsv("Porcentaje") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Tarjeta Débito / Crédito") . "," . sanitizarCeldaCsv("$" . number_format($balanceMedios['tarjeta']['total'], 0, ',', '.')) . "," . sanitizarCeldaCsv((string)$balanceMedios['tarjeta']['cantidad']) . "," . sanitizarCeldaCsv($pctsMedios['tarjeta'] . "%") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Transferencia Electrónica") . "," . sanitizarCeldaCsv("$" . number_format($balanceMedios['transferencia']['total'], 0, ',', '.')) . "," . sanitizarCeldaCsv((string)$balanceMedios['transferencia']['cantidad']) . "," . sanitizarCeldaCsv($pctsMedios['transferencia'] . "%") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Efectivo en Caja") . "," . sanitizarCeldaCsv("$" . number_format($balanceMedios['efectivo']['total'], 0, ',', '.')) . "," . sanitizarCeldaCsv((string)$balanceMedios['efectivo']['cantidad']) . "," . sanitizarCeldaCsv($pctsMedios['efectivo'] . "%") . "\r\n");
        if ($balanceMedios['otros']['cantidad'] > 0) {
            fputs($output, sanitizarCeldaCsv("Otros Medios") . "," . sanitizarCeldaCsv("$" . number_format($balanceMedios['otros']['total'], 0, ',', '.')) . "," . sanitizarCeldaCsv((string)$balanceMedios['otros']['cantidad']) . "," . sanitizarCeldaCsv($pctsMedios['otros'] . "%") . "\r\n");
        }
        fputs($output, sanitizarCeldaCsv("TOTAL RECAUDADO") . "," . sanitizarCeldaCsv("$" . number_format($totalRecaudado, 0, ',', '.')) . "," . sanitizarCeldaCsv((string)array_sum(array_column($balanceMedios, 'cantidad'))) . "," . sanitizarCeldaCsv("100%") . "\r\n");
        fputs($output, "\r\n");

        // SECCIÓN 4: PRESTACIONES CLÍNICAS REALES
        fputs($output, sanitizarCeldaCsv("4. PRESTACIONES CLÍNICAS MÁS SOLICITADAS") . "\r\n");
        fputs($output, sanitizarCeldaCsv("Prestación / Servicio") . "," . sanitizarCeldaCsv("Precio Catálogo") . "," . sanitizarCeldaCsv("Citas Realizadas") . "\r\n");
        foreach ($prestaciones as $p) {
            fputs($output, sanitizarCeldaCsv($p['nombre_servicio']) . "," . sanitizarCeldaCsv("$" . number_format($p['precio'], 0, ',', '.')) . "," . sanitizarCeldaCsv((string)$p['total_citas']) . "\r\n");
        }

        fclose($output);
        exit;
    }

    // ══════════════════════════════════════════════════════════════════════════
    // 6. RESPUESTA JSON ESTÁNDAR
    // ══════════════════════════════════════════════════════════════════════════
    echo json_encode([
        'success' => true,
        'message' => 'Reportes y balance operativo consultados exitosamente.',
        'data'    => [
            'periodo' => [
                'clave'       => $periodoClave,
                'etiqueta'    => $etiquetaPeriodo,
                'fecha_desde' => $fechaDesde,
                'fecha_hasta' => $fechaHasta
            ],
            'kpis' => [
                'total_citas'      => $totalCitas,
                'total_clientes'   => $totalClientes,
                'total_mascotas'   => $totalMascotas,
                'total_recaudado'  => $totalRecaudado,
                'pagos_pendientes' => $pagosPendientes
            ],
            'citas_estado'          => $distribucionCitas,
            'medios_pago'           => $mediosPago,
            'prestaciones_clinicas' => $prestaciones
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Recepción Error - Reportes] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor al procesar el reporte.'
    ], JSON_UNESCAPED_UNICODE);
}
