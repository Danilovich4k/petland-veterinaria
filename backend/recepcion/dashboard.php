<?php
declare(strict_types=1);

/**
 * Pet Land — API Recepción: Dashboard y Métricas Generales
 * Módulo de Recepción Operativa
 */

header('Content-Type: application/json; charset=utf-8');

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('X-XSS-Protection: 1; mode=block');
}

require_once __DIR__ . '/../auth/session.php';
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

// 2. Validar rol Recepcionista (id_rol = 2) o Administrador (id_rol = 1)
$idRol = obtenerIdRol();
if ($idRol !== 2 && $idRol !== 1) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso restringido al personal de recepción.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    $db = getDB();

    // KPI 1: Citas de hoy
    $stmtHoy = $db->query("SELECT COUNT(*) FROM citas WHERE fecha_cita = CURDATE()");
    $citasHoy = (int)$stmtHoy->fetchColumn();

    // KPI 2: Citas pendientes / confirmadas / en atención / reprogramadas
    $stmtPendientes = $db->query("SELECT COUNT(*) FROM citas WHERE estado IN ('Pendiente', 'Confirmada', 'En atención', 'En atencion', 'Reprogramada', '')");
    $citasPendientes = (int)$stmtPendientes->fetchColumn();

    // KPI 3: Clientes registrados
    $stmtClientes = $db->query("SELECT COUNT(*) FROM clientes");
    $clientesRegistrados = (int)$stmtClientes->fetchColumn();

    // KPI 4: Pagos pendientes (Consultado formalmente desde la tabla oficial de pagos en MySQL)
    $stmtPagosPend = $db->query("SELECT COUNT(*) FROM pagos WHERE estado = 'Pendiente'");
    $pagosPendientes = (int)$stmtPagosPend->fetchColumn();

    // Agenda de Hoy (Todas las citas programadas para hoy)
    $stmtAgenda = $db->query("
        SELECT 
            c.id_cita,
            c.fecha_cita,
            c.hora_cita,
            c.motivo,
            c.observaciones,
            c.estado,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie,
            m.raza,
            m.foto_url,
            s.id_servicio,
            s.nombre_servicio,
            s.precio,
            cl.id_cliente,
            CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
            uCli.telefono AS telefono_cliente,
            uCli.email AS email_cliente,
            p.id_profesional,
            CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(CONCAT(uProf.nombre, ' ', uProf.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad)) AS nombre_veterinario,
            p.especialidad
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
        INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
        LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.fecha_cita = CURDATE()
        ORDER BY c.hora_cita ASC
    ");
    $agendaHoy = $stmtAgenda->fetchAll();

    foreach ($agendaHoy as &$a) {
        if (empty($a['estado']) || $a['estado'] === 'En atencion' || $a['estado'] === 'En atención') {
            $a['estado'] = 'En atención';
        }
    }
    unset($a);

    // Próximas Citas Programadas
    $stmtProximas = $db->query("
        SELECT 
            c.id_cita,
            c.fecha_cita,
            c.hora_cita,
            c.motivo,
            c.observaciones,
            c.estado,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie,
            m.raza,
            m.foto_url,
            s.nombre_servicio,
            s.precio,
            CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
            CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(CONCAT(uProf.nombre, ' ', uProf.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad)) AS nombre_veterinario
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
        INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
        LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.fecha_cita >= CURDATE()
        ORDER BY c.fecha_cita ASC, c.hora_cita ASC
        LIMIT 10
    ");
    $proximasCitas = $stmtProximas->fetchAll();

    foreach ($proximasCitas as &$p) {
        if (empty($p['estado']) || $p['estado'] === 'En atencion' || $p['estado'] === 'En atención') {
            $p['estado'] = 'En atención';
        }
    }
    unset($p);

    // Citas Pendientes Recientes (fuente para reconstruir notificaciones de recepción tras F5)
    $stmtPendientesRecientes = $db->query("
        SELECT 
            c.id_cita,
            c.fecha_cita,
            c.hora_cita,
            c.motivo,
            c.observaciones,
            c.estado,
            c.fecha_creacion,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie,
            m.raza,
            m.foto_url,
            s.id_servicio,
            s.nombre_servicio,
            s.precio,
            cl.id_cliente,
            CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
            uCli.telefono AS telefono_cliente,
            uCli.email AS email_cliente,
            p.id_profesional,
            CONCAT('Dr(a). ', COALESCE(NULLIF(TRIM(CONCAT(uProf.nombre, ' ', uProf.apellido)), ''), NULLIF(TRIM(CONCAT(p.nombre, ' ', p.apellido)), ''), p.especialidad)) AS nombre_veterinario,
            p.especialidad
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
        INNER JOIN profesionales p ON c.id_profesional = p.id_profesional
        LEFT JOIN usuarios uProf ON p.id_usuario = uProf.id_usuario
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.estado IN ('Pendiente', 'Confirmada')
        ORDER BY c.fecha_creacion DESC
        LIMIT 20
    ");
    $citasPendientesRecientes = $stmtPendientesRecientes->fetchAll();

    foreach ($citasPendientesRecientes as &$pr) {
        if (empty($pr['estado']) || $pr['estado'] === 'En atencion' || $pr['estado'] === 'En atención') {
            $pr['estado'] = 'En atención';
        }
    }
    unset($pr);

    // ── Pacientes recientes (Mascotas atendidas en citas completadas en orden cronológico descendente) ──
    $stmtPacientesRecientes = $db->query("
        SELECT 
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie,
            m.raza,
            m.foto_url,
            cl.id_cliente,
            CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
            MAX(c.fecha_cita) AS ultima_atencion_raw,
            DATE_FORMAT(MAX(c.fecha_cita), '%d/%m/%Y') AS ultima_atencion_formateada
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        WHERE c.estado = 'Completada'
          AND c.fecha_cita <= CURDATE()
        GROUP BY m.id_mascota, m.nombre, m.especie, m.raza, m.foto_url, cl.id_cliente, u.nombre, u.apellido
        ORDER BY ultima_atencion_raw DESC
        LIMIT 5
    ");
    $pacientesRecientes = $stmtPacientesRecientes->fetchAll();

    // ── Recordatorios Recientes (Avisos clínicos y controles respaldados en MariaDB) ──
    $dtHoyChile    = new DateTime('today', new DateTimeZone('America/Santiago'));
    $dtMananaChile = (clone $dtHoyChile)->modify('+1 day');
    $hoyStr        = $dtHoyChile->format('Y-m-d');
    $mananaStr     = $dtMananaChile->format('Y-m-d');

    $recordatoriosRecientes = [];

    // A. Citas clínicas próximas/pendientes en una ventana de 7 días
    $stmtCitasRec = $db->query("
        SELECT 
            c.id_cita,
            c.fecha_cita,
            c.hora_cita,
            c.estado AS estado_cita,
            c.motivo,
            s.id_servicio,
            s.nombre_servicio,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota,
            cl.id_cliente,
            CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_tutor,
            uCli.telefono AS telefono_tutor
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.estado IN ('Pendiente', 'Confirmada')
          AND c.fecha_cita >= CURDATE()
          AND c.fecha_cita <= DATE_ADD(CURDATE(), INTERVAL 7 DAY)
        ORDER BY c.fecha_cita ASC, c.hora_cita ASC
        LIMIT 5
    ");
    $citasRec = $stmtCitasRec->fetchAll();

    foreach ($citasRec as $cr) {
        $fechaCita = $cr['fecha_cita'];
        $horaCita  = substr((string)$cr['hora_cita'], 0, 5);

        if ($fechaCita === $hoyStr) {
            $badgeTexto = 'Hoy ' . $horaCita;
            $badgeClass = 'badge-pending';
            $icono      = '🔴';
        } elseif ($fechaCita === $mananaStr) {
            $badgeTexto = 'Mañana ' . $horaCita;
            $badgeClass = 'badge-confirmed';
            $icono      = '🟠';
        } else {
            $d = DateTime::createFromFormat('Y-m-d', $fechaCita);
            $badgeTexto = ($d ? $d->format('d/m') : $fechaCita) . ' ' . $horaCita;
            $badgeClass = 'badge-scheduled';
            $icono      = '🔵';
        }

        $titulo = (string)$cr['nombre_servicio'];
        if (!empty($cr['motivo'])) {
            $motivoTexto = trim((string)$cr['motivo']);
            // Si el motivo ya comienza con "Control", se utiliza directamente para evitar duplicar el prefijo en la presentación
            if (stripos($motivoTexto, 'control') === 0) {
                $titulo = $motivoTexto;
            } elseif (stripos($cr['nombre_servicio'], 'control') !== false) {
                $titulo = 'Control: ' . $motivoTexto;
            } else {
                $titulo = $motivoTexto;
            }
        }

        $sub = "{$cr['nombre_mascota']} ({$cr['especie_mascota']}) · Tutor: {$cr['nombre_tutor']}";
        if (!empty($cr['telefono_tutor'])) {
            $sub .= " ({$cr['telefono_tutor']})";
        }

        $recordatoriosRecientes[] = [
            'id'          => 'cita_' . $cr['id_cita'],
            'tipo'        => 'cita',
            'titulo'      => $titulo,
            'badge'       => $badgeTexto,
            'badge_class' => $badgeClass,
            'icono'       => $icono,
            'subtitulo'   => $sub,
            'id_mascota'  => (int)$cr['id_mascota'],
            'id_cita'     => (int)$cr['id_cita'],
            'fecha'       => $fechaCita,
            'hora'        => $horaCita
        ];
    }

    // B. Vacunas próximas en los siguientes 7 días (Solo si existen registros reales)
    $stmtVacRec = $db->query("
        SELECT 
            v.id_vacuna,
            v.fecha_proxima_dosis AS fecha_recordatorio,
            v.nombre_vacuna,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota,
            CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_tutor,
            uCli.telefono AS telefono_tutor
        FROM vacunas v
        INNER JOIN mascotas m ON v.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
        INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
        WHERE v.fecha_proxima_dosis IS NOT NULL
          AND v.fecha_proxima_dosis >= CURDATE()
          AND v.fecha_proxima_dosis <= DATE_ADD(CURDATE(), INTERVAL 7 DAY)
        ORDER BY v.fecha_proxima_dosis ASC
        LIMIT 3
    ");
    $vacunasRec = $stmtVacRec->fetchAll();

    foreach ($vacunasRec as $vr) {
        $fechaVac = $vr['fecha_recordatorio'];
        if ($fechaVac === $hoyStr) {
            $badgeTexto = 'Hoy';
            $badgeClass = 'badge-pending';
            $icono      = '💉';
        } elseif ($fechaVac === $mananaStr) {
            $badgeTexto = 'Mañana';
            $badgeClass = 'badge-confirmed';
            $icono      = '💉';
        } else {
            $d = DateTime::createFromFormat('Y-m-d', $fechaVac);
            $badgeTexto = $d ? $d->format('d/m') : $fechaVac;
            $badgeClass = 'badge-scheduled';
            $icono      = '💉';
        }

        $sub = "{$vr['nombre_mascota']} ({$vr['especie_mascota']}) · Tutor: {$vr['nombre_tutor']}";
        if (!empty($vr['telefono_tutor'])) {
            $sub .= " ({$vr['telefono_tutor']})";
        }

        $recordatoriosRecientes[] = [
            'id'          => 'vacuna_' . $vr['id_vacuna'],
            'tipo'        => 'vacuna',
            'titulo'      => 'Refuerzo: ' . $vr['nombre_vacuna'],
            'badge'       => $badgeTexto,
            'badge_class' => $badgeClass,
            'icono'       => $icono,
            'subtitulo'   => $sub,
            'id_mascota'  => (int)$vr['id_mascota'],
            'fecha'       => $fechaVac
        ];
    }

    // C. Tratamientos activos con fecha de control o término en los siguientes 7 días (Solo si existen registros reales)
    $stmtTratRec = $db->query("
        SELECT 
            t.id_tratamiento,
            t.fecha_termino AS fecha_recordatorio,
            t.titulo AS titulo_tratamiento,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie AS especie_mascota,
            CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_tutor,
            uCli.telefono AS telefono_tutor
        FROM tratamientos t
        INNER JOIN mascotas m ON t.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
        INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
        WHERE t.estado = 'En curso'
          AND t.fecha_termino IS NOT NULL
          AND t.fecha_termino >= CURDATE()
          AND t.fecha_termino <= DATE_ADD(CURDATE(), INTERVAL 7 DAY)
        ORDER BY t.fecha_termino ASC
        LIMIT 3
    ");
    $tratamientosRec = $stmtTratRec->fetchAll();

    foreach ($tratamientosRec as $tr) {
        $fechaTrat = $tr['fecha_recordatorio'];
        if ($fechaTrat === $hoyStr) {
            $badgeTexto = 'Hoy';
            $badgeClass = 'badge-pending';
            $icono      = '💊';
        } elseif ($fechaTrat === $mananaStr) {
            $badgeTexto = 'Mañana';
            $badgeClass = 'badge-confirmed';
            $icono      = '💊';
        } else {
            $d = DateTime::createFromFormat('Y-m-d', $fechaTrat);
            $badgeTexto = $d ? $d->format('d/m') : $fechaTrat;
            $badgeClass = 'badge-scheduled';
            $icono      = '💊';
        }

        $sub = "{$tr['nombre_mascota']} ({$tr['especie_mascota']}) · Tutor: {$tr['nombre_tutor']}";
        if (!empty($tr['telefono_tutor'])) {
            $sub .= " ({$tr['telefono_tutor']})";
        }

        $recordatoriosRecientes[] = [
            'id'          => 'tratamiento_' . $tr['id_tratamiento'],
            'tipo'        => 'tratamiento',
            'titulo'      => 'Término de tratamiento: ' . $tr['titulo_tratamiento'],
            'badge'       => $badgeTexto,
            'badge_class' => $badgeClass,
            'icono'       => $icono,
            'subtitulo'   => $sub,
            'id_mascota'  => (int)$tr['id_mascota'],
            'fecha'       => $fechaTrat
        ];
    }

    echo json_encode([
        'success' => true,
        'message' => 'Dashboard recepcionista obtenido exitosamente.',
        'data' => [
            'kpis' => [
                'citas_hoy'            => $citasHoy,
                'citas_pendientes'     => $citasPendientes,
                'clientes_registrados' => $clientesRegistrados,
                'pagos_pendientes'     => $pagosPendientes
            ],
            'agenda_hoy'                 => $agendaHoy,
            'proximas_citas'             => $proximasCitas,
            'citas_pendientes_recientes' => $citasPendientesRecientes,
            'pacientes_recientes'        => $pacientesRecientes,
            'recordatorios_recientes'    => $recordatoriosRecientes
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Recepción Error - Dashboard] ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Ocurrió un error interno del servidor.'
    ], JSON_UNESCAPED_UNICODE);
}
