<?php
declare(strict_types=1);

/**
 * Pet Land — API Médica: Dashboard Veterinario
 * Base de Datos Oficial: pet_land
 * Alcance estricto: id_profesional resuelto desde la sesión PHP activa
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

// 2. Validar rol Veterinario (id_rol = 3)
if (obtenerIdRol() !== 3) {
    http_response_code(403);
    echo json_encode([
        'success' => false,
        'message' => 'Acceso restringido a profesionales médicos veterinarios.'
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$idUsuario = (int)$_SESSION['usuario_id'];
$db = getDB();

try {
    // 3. Resolver datos del profesional y usuario autenticado
    $stmtProf = $db->prepare("
        SELECT 
            p.id_profesional, 
            p.especialidad, 
            p.nro_colegiatura, 
            p.estado,
            u.nombre,
            u.apellido,
            u.email,
            u.telefono
        FROM profesionales p
        INNER JOIN usuarios u ON p.id_usuario = u.id_usuario
        WHERE p.id_usuario = :id_usuario 
        LIMIT 1
    ");
    $stmtProf->execute([':id_usuario' => $idUsuario]);
    $prof = $stmtProf->fetch();

    if (!$prof || $prof['estado'] !== 'activo') {
        http_response_code(403);
        echo json_encode([
            'success' => false,
            'message' => 'Tu perfil profesional no se encuentra activo o no está registrado.'
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $idProfesional = (int)$prof['id_profesional'];
    $nombreDr = trim($prof['nombre'] . ' ' . $prof['apellido']);
    $nInit = function_exists('mb_substr') ? mb_substr($prof['nombre'] ?? '', 0, 1) : substr($prof['nombre'] ?? '', 0, 1);
    $aInit = function_exists('mb_substr') ? mb_substr($prof['apellido'] ?? '', 0, 1) : substr($prof['apellido'] ?? '', 0, 1);
    $iniciales = function_exists('mb_strtoupper') ? mb_strtoupper($nInit . $aInit) : strtoupper($nInit . $aInit);

    // 4. Calcular KPIs en tiempo real para este profesional
    // KPI 1: Citas de hoy (Total programadas para hoy)
    $stmtHoy = $db->prepare("
        SELECT COUNT(*) 
        FROM citas 
        WHERE id_profesional = :id_prof 
          AND fecha_cita = CURDATE()
          AND estado != 'Cancelada'
    ");
    $stmtHoy->execute([':id_prof' => $idProfesional]);
    $citasHoy = (int)$stmtHoy->fetchColumn();

    // KPI 2: Citas pendientes (Por atender hoy)
    $stmtPendientes = $db->prepare("
        SELECT COUNT(*) 
        FROM citas 
        WHERE id_profesional = :id_prof 
          AND fecha_cita = CURDATE()
          AND estado IN ('Pendiente', 'Confirmada', 'En atención', 'Reprogramada')
    ");
    $stmtPendientes->execute([':id_prof' => $idProfesional]);
    $citasPendientes = (int)$stmtPendientes->fetchColumn();

    // KPI 3: Pacientes atendidos hoy
    $stmtAtendidosHoy = $db->prepare("
        SELECT COUNT(*) 
        FROM citas 
        WHERE id_profesional = :id_prof 
          AND fecha_cita = CURDATE()
          AND estado = 'Completada'
    ");
    $stmtAtendidosHoy->execute([':id_prof' => $idProfesional]);
    $pacientesAtendidosHoy = (int)$stmtAtendidosHoy->fetchColumn();

    // KPI 4: Urgencias pendientes / de hoy
    $stmtUrgencias = $db->prepare("
        SELECT COUNT(*) 
        FROM citas c
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.id_profesional = :id_prof 
          AND c.fecha_cita = CURDATE()
          AND (s.nombre_servicio LIKE '%Urgencia%' OR c.motivo LIKE '%Urgencia%')
          AND c.estado != 'Cancelada'
    ");
    $stmtUrgencias->execute([':id_prof' => $idProfesional]);
    $urgenciasHoy = (int)$stmtUrgencias->fetchColumn();

    // KPI 5: Recordatorios clínicos (Fichas clínicas pendientes de registrar + vacunas próximas en 7 días)
    $stmtFichasPend = $db->prepare("
        SELECT c.id_cita, c.id_mascota 
        FROM citas c
        WHERE c.id_profesional = :id_prof 
          AND c.estado IN ('En atención', 'Completada')
          AND NOT EXISTS (
              SELECT 1 FROM fichas_clinicas fc WHERE fc.id_cita = c.id_cita
          )
        ORDER BY c.fecha_cita DESC, c.hora_cita DESC
    ");
    $stmtFichasPend->execute([':id_prof' => $idProfesional]);
    $fichasPendientesList = $stmtFichasPend->fetchAll(PDO::FETCH_ASSOC);
    $fichasPendientes = count($fichasPendientesList);
    $firstPendingMascotaId = $fichasPendientes > 0 ? (int)$fichasPendientesList[0]['id_mascota'] : null;

    $stmtVacRec = $db->prepare("
        SELECT COUNT(*) 
        FROM vacunas v
        INNER JOIN mascotas m ON v.id_mascota = m.id_mascota
        WHERE v.fecha_proxima_dosis BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 7 DAY)
          AND EXISTS (
              SELECT 1 FROM citas c WHERE c.id_mascota = m.id_mascota AND c.id_profesional = :id_prof
          )
    ");
    $stmtVacRec->execute([':id_prof' => $idProfesional]);
    $vacunasProximas = (int)$stmtVacRec->fetchColumn();

    $totalRecordatorios = $fichasPendientes + $vacunasProximas;

    // 5. Agenda de Hoy
    $stmtAgenda = $db->prepare("
        SELECT 
            c.id_cita,
            c.fecha_cita,
            DATE_FORMAT(c.fecha_cita, '%d/%m/%Y') AS fecha_formateada,
            c.hora_cita,
            DATE_FORMAT(c.hora_cita, '%H:%i') AS hora_formateada,
            c.motivo,
            c.observaciones,
            c.estado,
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie,
            m.raza,
            m.foto_url,
            m.sexo,
            m.peso_kg,
            m.fecha_nacimiento,
            TIMESTAMPDIFF(YEAR, m.fecha_nacimiento, CURDATE()) AS edad_anios,
            s.id_servicio,
            s.nombre_servicio,
            cl.id_cliente,
            CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
            u.telefono AS telefono_tutor,
            u.email AS email_tutor
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        WHERE c.id_profesional = :id_prof
          AND c.fecha_cita = CURDATE()
        ORDER BY c.hora_cita ASC
    ");
    $stmtAgenda->execute([':id_prof' => $idProfesional]);
    $agendaHoy = $stmtAgenda->fetchAll();

    // 5b. Próximas Citas Pendientes (hoy y fechas futuras)
    $stmtProximas = $db->prepare("
        SELECT 
            c.id_cita,
            c.fecha_cita,
            DATE_FORMAT(c.fecha_cita, '%d/%m/%Y') AS fecha_formateada,
            c.hora_cita,
            DATE_FORMAT(c.hora_cita, '%H:%i') AS hora_formateada,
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
            cl.id_cliente,
            CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo,
            u.telefono AS telefono_tutor,
            u.email AS email_tutor
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        INNER JOIN clientes cl ON c.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        WHERE c.id_profesional = :id_prof
          AND c.estado IN ('Pendiente', 'Confirmada')
          AND c.fecha_cita >= CURDATE()
        ORDER BY c.fecha_cita ASC, c.hora_cita ASC
        LIMIT 10
    ");
    $stmtProximas->execute([':id_prof' => $idProfesional]);
    $proximasCitasPendientes = $stmtProximas->fetchAll();

    // 6. Pacientes Recientes (últimas mascotas atendidas)
    $stmtPacientes = $db->prepare("
        SELECT 
            m.id_mascota,
            m.nombre AS nombre_mascota,
            m.especie,
            m.raza,
            m.foto_url,
            m.sexo,
            m.fecha_nacimiento,
            TIMESTAMPDIFF(YEAR, m.fecha_nacimiento, CURDATE()) AS edad_anios,
            DATE_FORMAT(MAX(c.fecha_cita), '%d/%m/%Y') AS ultima_atencion_formateada,
            MAX(c.fecha_cita) AS ultima_atencion_raw,
            CONCAT(u.nombre, ' ', u.apellido) AS tutor_completo
        FROM citas c
        INNER JOIN mascotas m ON c.id_mascota = m.id_mascota
        INNER JOIN clientes cl ON m.id_cliente = cl.id_cliente
        INNER JOIN usuarios u ON cl.id_usuario = u.id_usuario
        WHERE c.id_profesional = :id_prof
          AND c.estado = 'Completada'
          AND c.fecha_cita <= CURDATE()
        GROUP BY m.id_mascota
        ORDER BY ultima_atencion_raw DESC
        LIMIT 5
    ");
    $stmtPacientes->execute([':id_prof' => $idProfesional]);
    $pacientesRecientes = $stmtPacientes->fetchAll();

    // 7. Alertas Importantes Reales
    $alertas = [];

    // A. Citas con urgencia de hoy
    if ($urgenciasHoy > 0) {
        $alertas[] = [
            'id'          => 'alerta_urgencia',
            'tipo'        => 'Urgencia',
            'icono'       => '⚡',
            'titulo'      => 'Atenciones de urgencia hoy',
            'descripcion' => "Tienes $urgenciasHoy atención(es) prioritaria(s) programada(s) para hoy.",
            'badge'       => 'Prioritario',
            'badge_class' => 'badge-cancelled',
            'modulo'      => 'seccion-citas'
        ];
    }

    // B. Fichas clínicas pendientes de registro
    if ($fichasPendientes > 0) {
        $alertas[] = [
            'id'          => 'alerta_fichas',
            'tipo'        => 'Ficha Clínica',
            'icono'       => '📋',
            'titulo'      => 'Fichas clínicas pendientes',
            'descripcion' => "Existen $fichasPendientes atención(es) completada(s) sin ficha clínica registrada.",
            'badge'       => 'Pendiente',
            'badge_class' => 'badge-warning',
            'modulo'      => 'seccion-fichas',
            'id_mascota'  => $firstPendingMascotaId
        ];
    }

    // C. Próximas dosis de vacunas en 7 días
    if ($vacunasProximas > 0) {
        $alertas[] = [
            'id'          => 'alerta_vacunas',
            'tipo'        => 'Vacunación',
            'icono'       => '💉',
            'titulo'      => 'Próximos refuerzos de vacunación',
            'descripcion' => "$vacunasProximas paciente(s) requieren refuerzo de vacuna esta semana.",
            'badge'       => 'Seguimiento',
            'badge_class' => 'badge-pending',
            'modulo'      => 'seccion-tratamientos'
        ];
    }

    // 8. Respuesta estructurada
    echo json_encode([
        'success' => true,
        'message' => 'Dashboard veterinario obtenido correctamente.',
        'data' => [
            'id_profesional' => $idProfesional,
            'profesional' => [
                'id_profesional' => $idProfesional,
                'nombre'         => $prof['nombre'],
                'apellido'       => $prof['apellido'],
                'nombre_completo'=> 'Dr. ' . $prof['nombre'] . ' ' . $prof['apellido'],
                'email'          => $prof['email'],
                'especialidad'   => $prof['especialidad'] ?: 'Medicina General Veterinaria',
                'colegiatura'    => $prof['nro_colegiatura'] ?: 'COLVET-' . str_pad((string)$idProfesional, 4, '0', STR_PAD_LEFT),
                'iniciales'      => $iniciales
            ],
            'kpis' => [
                'citas_hoy'           => $citasHoy,
                'citas_pendientes'    => $citasPendientes,
                'pacientes_atendidos' => $pacientesAtendidosHoy,
                'urgencias_hoy'       => $urgenciasHoy,
                'total_recordatorios' => $totalRecordatorios,
                'fichas_pendientes'   => $fichasPendientes
            ],
            'agenda_hoy'                => $agendaHoy,
            'proximas_citas_pendientes' => $proximasCitasPendientes,
            'pacientes_recientes'       => $pacientesRecientes,
            'alertas'                   => $alertas
        ]
    ], JSON_UNESCAPED_UNICODE);

} catch (Throwable $e) {
    error_log('[PetLand Vet Error - Dashboard] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Error al procesar el dashboard veterinario.',
        'error'   => 'Error interno del servidor'
    ], JSON_UNESCAPED_UNICODE);
}
