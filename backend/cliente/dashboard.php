<?php
declare(strict_types=1);

/**
 * Pet Land — API Cliente: Dashboard General
 * KPIs en tiempo real, resumen de mascotas destacadas y próximas citas del tutor en sesión.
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
    echo json_encode([
        'success' => false,
        'message' => 'Sesión no iniciada.'
    ], JSON_UNESCAPED_UNICODE);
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
    // 1. Obtener id_cliente vinculado al usuario
    $stmtCli = $db->prepare("SELECT id_cliente FROM clientes WHERE id_usuario = :id_usuario LIMIT 1");
    $stmtCli->execute([':id_usuario' => $idUsuario]);
    $idCliente = $stmtCli->fetchColumn();

    if (!$idCliente) {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'No se encontró registro de cliente asociado a esta cuenta.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $idCliente = (int)$idCliente;

    // 2. KPIs reales desde MySQL
    // A. Total mascotas activas
    $stmtMascotasCount = $db->prepare("
        SELECT COUNT(*) 
        FROM mascotas 
        WHERE id_cliente = :id_cliente AND estado = 'activo'
    ");
    $stmtMascotasCount->execute([':id_cliente' => $idCliente]);
    $totalMascotas = (int)$stmtMascotasCount->fetchColumn();

    // B. Total citas pendientes / confirmadas (futuras o de hoy)
    $stmtCitasPendientes = $db->prepare("
        SELECT COUNT(*) 
        FROM citas 
        WHERE id_cliente = :id_cliente 
          AND estado IN ('Pendiente', 'Confirmada', 'Reprogramada')
          AND fecha_cita >= CURDATE()
    ");
    $stmtCitasPendientes->execute([':id_cliente' => $idCliente]);
    $totalCitasPendientes = (int)$stmtCitasPendientes->fetchColumn();

    // C. Total atenciones médicas realizadas (citas completadas o fichas clínicas)
    $stmtAtenciones = $db->prepare("
        SELECT COUNT(*) 
        FROM citas 
        WHERE id_cliente = :id_cliente AND estado = 'Completada'
    ");
    $stmtAtenciones->execute([':id_cliente' => $idCliente]);
    $totalAtenciones = (int)$stmtAtenciones->fetchColumn();

    // Si no hay citas completadas, verificar fichas clínicas acumuladas
    if ($totalAtenciones === 0) {
        $stmtFichas = $db->prepare("
            SELECT COUNT(f.id_ficha)
            FROM fichas_clinicas f
            INNER JOIN mascotas m ON f.id_mascota = m.id_mascota
            WHERE m.id_cliente = :id_cliente
        ");
        $stmtFichas->execute([':id_cliente' => $idCliente]);
        $totalAtenciones = (int)$stmtFichas->fetchColumn();
    }

    // 3. Mascotas destacadas del cliente (hasta 6)
    $stmtMascotas = $db->prepare("
        SELECT 
            m.id_mascota,
            m.nombre,
            m.especie,
            m.raza,
            m.sexo,
            m.fecha_nacimiento,
            m.peso_kg,
            m.color,
            m.foto_url,
            m.estado
        FROM mascotas m
        WHERE m.id_cliente = :id_cliente AND m.estado = 'activo'
        ORDER BY m.id_mascota ASC
        LIMIT 6
    ");
    $stmtMascotas->execute([':id_cliente' => $idCliente]);
    $mascotasDestacadas = $stmtMascotas->fetchAll();

    // 4. Próximas citas programadas del cliente (futuras, orden cronológico ascendente)
    $stmtCitas = $db->prepare("
        SELECT 
            c.id_cita,
            c.fecha_cita,
            DATE_FORMAT(c.fecha_cita, '%d/%m/%Y') AS fecha_formateada,
            DATE_FORMAT(c.hora_cita, '%H:%i') AS hora_formateada,
            DATE_FORMAT(c.fecha_cita, '%d') AS fecha_dia,
            DATE_FORMAT(c.fecha_cita, '%m') AS fecha_mes_num,
            DATE_FORMAT(c.fecha_cita, '%Y') AS fecha_anio,
            c.hora_cita,
            c.motivo,
            c.estado,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota,
            s.id_servicio,
            s.nombre_servicio,
            CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(p.nombre), ''), u_prof.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), u_prof.apellido)) AS profesional
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
        LEFT JOIN usuarios u_prof ON p.id_usuario = u_prof.id_usuario
        WHERE c.id_cliente = :id_cliente
          AND c.fecha_cita >= CURDATE()
          AND c.estado NOT IN ('Cancelada', 'Completada')
        ORDER BY c.fecha_cita ASC, c.hora_cita ASC
        LIMIT 5
    ");
    $stmtCitas->execute([':id_cliente' => $idCliente]);
    $proximasCitas = $stmtCitas->fetchAll();

    $mesesEs = [
        1 => 'Enero', 2 => 'Febrero', 3 => 'Marzo', 4 => 'Abril',
        5 => 'Mayo', 6 => 'Junio', 7 => 'Julio', 8 => 'Agosto',
        9 => 'Septiembre', 10 => 'Octubre', 11 => 'Noviembre', 12 => 'Diciembre'
    ];
    foreach ($proximasCitas as &$pc) {
        $mNum = (int)($pc['fecha_mes_num'] ?? date('n', strtotime($pc['fecha_cita'])));
        $pc['mes_nombre'] = $mesesEs[$mNum] ?? '';
        $pc['mes_anio'] = ($mesesEs[$mNum] ?? '') . ' ' . ($pc['fecha_anio'] ?? date('Y', strtotime($pc['fecha_cita'])));
    }
    unset($pc);

    $proximaCitaDestacada = !empty($proximasCitas) ? $proximasCitas[0] : null;

    // 4.1. Historial reciente de atenciones médicas reales del cliente
    $stmtHistRec = $db->prepare("
        SELECT 
            f.id_ficha,
            f.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota,
            f.fecha_atencion,
            DATE_FORMAT(f.fecha_atencion, '%d/%m/%Y') AS fecha_formateada,
            DATE_FORMAT(f.fecha_atencion, '%d') AS fecha_dia,
            DATE_FORMAT(f.fecha_atencion, '%m') AS fecha_mes_num,
            f.motivo_consulta AS motivo,
            f.diagnostico,
            f.tratamiento AS indicaciones,
            CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(p.nombre), ''), u_prof.nombre), ' ', COALESCE(NULLIF(TRIM(p.apellido), ''), u_prof.apellido)) AS profesional
        FROM fichas_clinicas f
        INNER JOIN mascotas m ON f.id_mascota = m.id_mascota
        INNER JOIN profesionales p ON f.id_profesional = p.id_profesional
        LEFT JOIN usuarios u_prof ON p.id_usuario = u_prof.id_usuario
        WHERE m.id_cliente = :id_cliente
        ORDER BY f.fecha_atencion DESC
        LIMIT 4
    ");
    $stmtHistRec->execute([':id_cliente' => $idCliente]);
    $historialReciente = $stmtHistRec->fetchAll();

    $mesesCortosEs = [
        1 => 'ENE', 2 => 'FEB', 3 => 'MAR', 4 => 'ABR',
        5 => 'MAY', 6 => 'JUN', 7 => 'JUL', 8 => 'AGO',
        9 => 'SEP', 10 => 'OCT', 11 => 'NOV', 12 => 'DIC'
    ];
    foreach ($historialReciente as &$hr) {
        $dt = strtotime((string)$hr['fecha_atencion']);
        $dia = date('d', $dt);
        $mes = (int)date('n', $dt);
        $hr['fecha_tag'] = $dia . ' ' . ($mesesCortosEs[$mes] ?? 'MES');
    }
    unset($hr);

    // 5. Obtener Recordatorios Reales del Cliente
    $recordatorios = [];

    // A. Próximos refuerzos de Vacunas
    $stmtVacRec = $db->prepare("
        SELECT 
            v.id_vacuna,
            'Vacuna' AS tipo,
            v.nombre_vacuna AS titulo,
            'Próximo refuerzo de inmunización' AS descripcion,
            v.fecha_proxima_dosis AS fecha_raw,
            DATE_FORMAT(v.fecha_proxima_dosis, '%d/%m/%Y') AS fecha_formateada,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota
        FROM vacunas v
        INNER JOIN mascotas m ON v.id_mascota = m.id_mascota
        WHERE m.id_cliente = :id_cliente 
          AND v.fecha_proxima_dosis IS NOT NULL
    ");
    $stmtVacRec->execute([':id_cliente' => $idCliente]);
    $vacRecs = $stmtVacRec->fetchAll();
    foreach ($vacRecs as $vr) {
        $recordatorios[] = [
            'id'             => 'vac_' . $vr['id_vacuna'],
            'tipo'           => 'Vacuna',
            'icono'          => '💉',
            'titulo'         => $vr['titulo'],
            'descripcion'    => $vr['descripcion'],
            'fecha_raw'      => $vr['fecha_raw'],
            'fecha'          => $vr['fecha_formateada'],
            'id_mascota'     => (int)$vr['id_mascota'],
            'nombre_mascota' => $vr['nombre_mascota'],
            'especie_mascota'=> $vr['especie_mascota'] ?? '',
            'modulo_destino' => 'seccion-ficha-mascota'
        ];
    }

    // B. Tratamientos médicos activos / en curso
    $stmtTratRec = $db->prepare("
        SELECT 
            t.id_tratamiento,
            'Medicamento' AS tipo,
            t.titulo,
            COALESCE(t.descripcion, 'Administrar según indicación médica') AS descripcion,
            COALESCE(t.fecha_termino, t.fecha_inicio) AS fecha_raw,
            DATE_FORMAT(COALESCE(t.fecha_termino, t.fecha_inicio), '%d/%m/%Y') AS fecha_formateada,
            t.estado,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota
        FROM tratamientos t
        INNER JOIN mascotas m ON t.id_mascota = m.id_mascota
        WHERE m.id_cliente = :id_cliente 
          AND t.estado IN ('En curso', 'Activo', 'Pendiente')
    ");
    $stmtTratRec->execute([':id_cliente' => $idCliente]);
    $tratRecs = $stmtTratRec->fetchAll();
    foreach ($tratRecs as $tr) {
        $recordatorios[] = [
            'id'             => 'trat_' . $tr['id_tratamiento'],
            'tipo'           => 'Medicamento',
            'icono'          => '💊',
            'titulo'         => $tr['titulo'],
            'descripcion'    => $tr['descripcion'],
            'fecha_raw'      => $tr['fecha_raw'],
            'fecha'          => $tr['fecha_formateada'],
            'id_mascota'     => (int)$tr['id_mascota'],
            'nombre_mascota' => $tr['nombre_mascota'],
            'especie_mascota'=> $tr['especie_mascota'] ?? '',
            'modulo_destino' => 'seccion-ficha-mascota'
        ];
    }

    // C. Citas confirmadas / próximas agendadas (recordatorios de cita)
    $stmtCitasRec = $db->prepare("
        SELECT 
            c.id_cita,
            CASE 
                WHEN s.nombre_servicio LIKE '%Preventivo%' OR s.nombre_servicio LIKE '%Control%' THEN 'Control preventivo'
                WHEN s.nombre_servicio LIKE '%Vacun%' OR s.nombre_servicio LIKE '%Desparasita%' THEN 'Desparasitación'
                ELSE 'Cita médica'
            END AS tipo,
            s.nombre_servicio AS titulo,
            CONCAT('Hora: ', DATE_FORMAT(c.hora_cita, '%H:%i'), ' · ', COALESCE(c.motivo, 'Atención médica agendada')) AS descripcion,
            c.fecha_cita AS fecha_raw,
            DATE_FORMAT(c.fecha_cita, '%d/%m/%Y') AS fecha_formateada,
            c.estado,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.id_cliente = :id_cliente
          AND c.estado IN ('Confirmada', 'Reprogramada')
          AND c.fecha_cita >= CURDATE()
    ");
    $stmtCitasRec->execute([':id_cliente' => $idCliente]);
    $citasRecs = $stmtCitasRec->fetchAll();
    foreach ($citasRecs as $cr) {
        $icono = ($cr['tipo'] === 'Control preventivo') ? '🩺' : (($cr['tipo'] === 'Desparasitación') ? '🛡️' : '📅');
        $recordatorios[] = [
            'id'             => 'cita_' . $cr['id_cita'],
            'tipo'           => $cr['tipo'],
            'icono'          => $icono,
            'titulo'         => $cr['titulo'],
            'descripcion'    => $cr['descripcion'],
            'fecha_raw'      => $cr['fecha_raw'],
            'fecha'          => $cr['fecha_formateada'],
            'id_mascota'     => (int)$cr['id_mascota'],
            'nombre_mascota' => $cr['nombre_mascota'],
            'especie_mascota'=> $cr['especie_mascota'] ?? '',
            'modulo_destino' => 'seccion-citas'
        ];
    }

    // Ordenar cronológicamente (los más próximos primero)
    usort($recordatorios, function($a, $b) {
        return strcmp($a['fecha_raw'], $b['fecha_raw']);
    });

    // Asignar estado temporal ('Próximo', 'Pendiente', 'Vencido')
    $hoy = date('Y-m-d');
    $limiteProximo = date('Y-m-d', strtotime('+7 days'));
    foreach ($recordatorios as &$rec) {
        if ($rec['fecha_raw'] < $hoy) {
            $rec['estado_badge'] = 'Vencido';
            $rec['badge_class']  = 'badge-cancelled';
        } elseif ($rec['fecha_raw'] <= $limiteProximo) {
            $rec['estado_badge'] = 'Próximo';
            $rec['badge_class']  = 'badge-warning';
        } else {
            $rec['estado_badge'] = 'Pendiente';
            $rec['badge_class']  = 'badge-pending';
        }
    }
    unset($rec);

    $totalRecordatorios = count($recordatorios);

    echo json_encode([
        'success' => true,
        'data' => [
            'kpis' => [
                'total_mascotas'        => $totalMascotas,
                'citas_pendientes'      => $totalCitasPendientes,
                'total_recordatorios'   => $totalRecordatorios,
                'atenciones_realizadas' => $totalAtenciones
            ],
            'mascotas_destacadas'    => $mascotasDestacadas,
            'proximas_citas'         => $proximasCitas,
            'proxima_cita_destacada' => $proximaCitaDestacada,
            'historial_reciente'     => $historialReciente,
            'recordatorios'          => $recordatorios
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Cliente Error - Dashboard] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error al cargar el dashboard del cliente.',
        'error'   => 'Error interno del servidor'
    ], JSON_UNESCAPED_UNICODE);
}
