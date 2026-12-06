<?php
declare(strict_types=1);

/**
 * Pet Land — Helper Centralizado de Gestión y Sincronización de Pagos
 * Arquitectura: Soporte modular transaccional e idempotente para citas y caja
 */

/**
 * Obtiene el precio oficial y datos de un servicio desde el catálogo.
 *
 * @param PDO $pdo
 * @param int $idServicio
 * @return array|null Retorna el array con datos del servicio o null si no existe.
 */
function obtenerServicioCatalogo(PDO $pdo, int $idServicio): ?array
{
    if ($idServicio <= 0) {
        return null;
    }
    $stmt = $pdo->prepare("SELECT id_servicio, nombre_servicio, precio FROM servicios WHERE id_servicio = :id LIMIT 1");
    $stmt->execute([':id' => $idServicio]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

/**
 * Genera automáticamente un pago con estado 'Pendiente' para una cita médica completada.
 * Operación transaccional e idempotente: no duplica cobros activos para la misma prestación.
 *
 * @param PDO $pdo Conexión PDO activa (puede estar dentro de una transacción existente)
 * @param int $idCita ID de la cita médica
 * @param int|null $idUsuarioRegistro ID del usuario que registra/completa la atención
 * @return array Resultado de la operación: ['success' => bool, 'created' => bool, 'id_pago' => int, ...]
 */
function generarPagoPendienteParaCita(PDO $pdo, int $idCita, ?int $idUsuarioRegistro = null): array
{
    if ($idCita <= 0) {
        return [
            'success' => false,
            'message' => 'Identificador de cita inválido para generar cobro.'
        ];
    }

    // 1. Obtener información de la cita y su servicio asociado
    $stmtCita = $pdo->prepare("
        SELECT 
            c.id_cita,
            c.id_cliente,
            c.id_mascota,
            c.id_servicio,
            c.estado AS estado_cita,
            s.precio AS precio_servicio,
            s.nombre_servicio
        FROM citas c
        INNER JOIN servicios s ON c.id_servicio = s.id_servicio
        WHERE c.id_cita = :id_cita
        LIMIT 1
    ");
    $stmtCita->execute([':id_cita' => $idCita]);
    $cita = $stmtCita->fetch(PDO::FETCH_ASSOC);

    if (!$cita) {
        return [
            'success' => false,
            'message' => 'No se encontró la cita o no tiene un servicio válido asociado en el catálogo.'
        ];
    }

    // No generar cobros para citas canceladas
    if ($cita['estado_cita'] === 'Cancelada') {
        return [
            'success' => false,
            'message' => 'No se puede generar un pago para una cita que se encuentra cancelada.'
        ];
    }

    $idServicio = (int)$cita['id_servicio'];
    $montoOficial = (float)$cita['precio_servicio'];

    // 2. Comprobar si ya existe un cobro activo (Pendiente o Pagado) para esta cita y servicio
    $stmtCheck = $pdo->prepare("
        SELECT id_pago, estado, monto, fecha_registro
        FROM pagos
        WHERE id_cita = :id_cita 
          AND id_servicio = :id_servicio 
          AND estado != 'Anulado'
        LIMIT 1
    ");
    $stmtCheck->execute([
        ':id_cita'     => $idCita,
        ':id_servicio' => $idServicio
    ]);
    $pagoExistente = $stmtCheck->fetch(PDO::FETCH_ASSOC);

    if ($pagoExistente) {
        return [
            'success'        => true,
            'already_exists' => true,
            'created'        => false,
            'id_pago'        => (int)$pagoExistente['id_pago'],
            'estado'         => (string)$pagoExistente['estado'],
            'monto'          => (float)$pagoExistente['monto'],
            'message'        => 'Ya existe un cobro activo registrado para esta cita.'
        ];
    }

    // 3. Inserción protegida con manejo de excepciones por concurrencia
    try {
        $obsAuto = 'Pago generado automáticamente al completar atención médica (Cita #' . $idCita . ' - ' . $cita['nombre_servicio'] . ')';

        $stmtInsert = $pdo->prepare("
            INSERT INTO pagos (
                id_cita,
                id_cliente,
                id_mascota,
                id_servicio,
                id_usuario_registro,
                monto,
                metodo_pago,
                estado,
                fecha_pago,
                observaciones,
                fecha_registro
            ) VALUES (
                :id_cita,
                :id_cliente,
                :id_mascota,
                :id_servicio,
                :id_usuario_registro,
                :monto,
                NULL,
                'Pendiente',
                NULL,
                :observaciones,
                NOW()
            )
        ");

        $stmtInsert->execute([
            ':id_cita'             => $idCita,
            ':id_cliente'          => (int)$cita['id_cliente'],
            ':id_mascota'          => (int)$cita['id_mascota'],
            ':id_servicio'         => $idServicio,
            ':id_usuario_registro' => $idUsuarioRegistro && $idUsuarioRegistro > 0 ? $idUsuarioRegistro : null,
            ':monto'               => $montoOficial,
            ':observaciones'       => $obsAuto
        ]);

        $nuevoIdPago = (int)$pdo->lastInsertId();

        return [
            'success'        => true,
            'already_exists' => false,
            'created'        => true,
            'id_pago'        => $nuevoIdPago,
            'estado'         => 'Pendiente',
            'monto'          => $montoOficial,
            'nombre_servicio'=> (string)$cita['nombre_servicio'],
            'message'        => 'Pago pendiente generado exitosamente en el sistema de caja.'
        ];

    } catch (PDOException $e) {
        // En caso de colisión concurrente (error 1062 / SQLSTATE 23000 por el índice único)
        if ($e->getCode() === '23000' || (isset($e->errorInfo[1]) && $e->errorInfo[1] === 1062)) {
            $stmtRecheck = $pdo->prepare("
                SELECT id_pago, estado, monto 
                FROM pagos 
                WHERE id_cita = :id_cita AND id_servicio = :id_servicio AND estado != 'Anulado'
                LIMIT 1
            ");
            $stmtRecheck->execute([':id_cita' => $idCita, ':id_servicio' => $idServicio]);
            $rowRecheck = $stmtRecheck->fetch(PDO::FETCH_ASSOC);

            if ($rowRecheck) {
                return [
                    'success'        => true,
                    'already_exists' => true,
                    'created'        => false,
                    'id_pago'        => (int)$rowRecheck['id_pago'],
                    'estado'         => (string)$rowRecheck['estado'],
                    'monto'          => (float)$rowRecheck['monto'],
                    'message'        => 'Cobro registrado simultáneamente por otra solicitud.'
                ];
            }
        }
        throw $e;
    }
}

/**
 * Sincroniza la anulación de pagos pendientes al cancelar una cita médica.
 * Conserva el historial íntegro sin eliminar registros. No anula automáticamente pagos ya cobrados ('Pagado').
 *
 * @param PDO $pdo
 * @param int $idCita
 * @param string|null $motivoCancelacion
 * @param int|null $idUsuarioSesion
 * @return array
 */
function sincronizarCancelacionCita(PDO $pdo, int $idCita, ?string $motivoCancelacion = null, ?int $idUsuarioSesion = null): array
{
    if ($idCita <= 0) {
        return ['success' => false, 'message' => 'ID de cita no válido.'];
    }

    $motivo = trim((string)($motivoCancelacion ?? 'Cancelación de cita'));
    $nota = ' [Anulado automáticamente por cancelación de cita ' . date('d/m/Y H:i') . ($motivo !== '' ? ': ' . $motivo : '') . ']';

    // 1. Anular pagos que estén en estado 'Pendiente'
    $stmtAnularPendientes = $pdo->prepare("
        UPDATE pagos 
        SET estado = 'Anulado',
            observaciones = CONCAT(IFNULL(observaciones, ''), :nota)
        WHERE id_cita = :id_cita AND estado = 'Pendiente'
    ");
    $stmtAnularPendientes->execute([
        ':id_cita' => $idCita,
        ':nota'    => $nota
    ]);
    $anulados = $stmtAnularPendientes->rowCount();

    // 2. Verificar si existen pagos con estado 'Pagado'
    $stmtPagados = $pdo->prepare("
        SELECT COUNT(*) 
        FROM pagos 
        WHERE id_cita = :id_cita AND estado = 'Pagado'
    ");
    $stmtPagados->execute([':id_cita' => $idCita]);
    $pagadosCount = (int)$stmtPagados->fetchColumn();

    return [
        'success'               => true,
        'pagos_anulados'        => $anulados,
        'pagos_pagados_activos' => $pagadosCount,
        'requiere_atencion_caja'=> ($pagadosCount > 0),
        'message'               => $pagadosCount > 0 
            ? "Se anularon $anulados cobro(s) pendiente(s). La cita tiene $pagadosCount pago(s) confirmado(s) que requiere(n) gestión administrativa de devolución."
            : "Cobros pendientes anulados correctamente ($anulados)."
    ];
}

/**
 * Procesa en ventanilla de caja la transición de un pago de 'Pendiente' a 'Pagado'.
 * Protegido contra condiciones de carrera, manipulación de montos y reintentos.
 *
 * @param PDO $pdo
 * @param int $idPago
 * @param string $metodoPago
 * @param float|null $montoRecibido
 * @param string|null $nroComprobante
 * @param string|null $observacionesAdicionales
 * @param int $idUsuarioSesion
 * @return array
 */
function procesarPagoPendiente(
    PDO $pdo,
    int $idPago,
    string $metodoPago,
    ?float $montoRecibido = null,
    ?string $nroComprobante = null,
    ?string $observacionesAdicionales = null,
    int $idUsuarioSesion = 0
): array {
    if ($idPago <= 0) {
        return ['success' => false, 'code' => 400, 'message' => 'Identificador de pago no especificado o inválido.'];
    }

    $metodosPermitidos = ['Tarjeta', 'Efectivo', 'Transferencia'];
    if (!in_array($metodoPago, $metodosPermitidos, true)) {
        return ['success' => false, 'code' => 400, 'message' => 'Método de pago no permitido. Seleccione Tarjeta, Efectivo o Transferencia.'];
    }

    // 1. Bloqueo pesimista de fila para evitar cobro concurrente doble
    $stmtSel = $pdo->prepare("
        SELECT 
            p.id_pago,
            p.id_cita,
            p.id_cliente,
            p.id_mascota,
            p.id_servicio,
            p.monto,
            p.estado,
            p.observaciones,
            p.fecha_registro,
            s.nombre_servicio,
            CONCAT(uCli.nombre, ' ', uCli.apellido) AS nombre_cliente,
            m.nombre AS nombre_mascota
        FROM pagos p
        INNER JOIN clientes cl ON p.id_cliente = cl.id_cliente
        INNER JOIN usuarios uCli ON cl.id_usuario = uCli.id_usuario
        INNER JOIN mascotas m ON p.id_mascota = m.id_mascota
        INNER JOIN servicios s ON p.id_servicio = s.id_servicio
        WHERE p.id_pago = :id
        FOR UPDATE
    ");
    $stmtSel->execute([':id' => $idPago]);
    $pago = $stmtSel->fetch(PDO::FETCH_ASSOC);

    if (!$pago) {
        return ['success' => false, 'code' => 404, 'message' => 'Comprobante de pago no encontrado en el sistema.'];
    }

    // 2. Comprobar que su estado sea estrictamente 'Pendiente'
    if ($pago['estado'] !== 'Pendiente') {
        return [
            'success' => false,
            'code'    => 409,
            'message' => 'El pago no se encuentra pendiente de cobro. Estado actual: ' . $pago['estado'] . '.'
        ];
    }

    $montoOficial = (float)$pago['monto'];
    $vuelto = 0.0;
    $montoRecibidoFinal = null;

    // 3. Validar efectivo recibido
    if ($metodoPago === 'Efectivo') {
        if ($montoRecibido !== null && $montoRecibido > 0) {
            if ($montoRecibido < $montoOficial) {
                $falta = $montoOficial - $montoRecibido;
                return [
                    'success' => false,
                    'code'    => 400,
                    'message' => "El efectivo recibido ($" . number_format($montoRecibido, 0, ',', '.') . ") es inferior al importe total a cobrar ($" . number_format($montoOficial, 0, ',', '.') . "). Falta: $" . number_format($falta, 0, ',', '.') . "."
                ];
            }
            $montoRecibidoFinal = $montoRecibido;
            $vuelto = max(0.0, $montoRecibido - $montoOficial);
        }
    }

    // 4. Formatear observaciones compuestas
    $obsComp = '';
    $nroCompClean = trim((string)($nroComprobante ?? ''));
    if ($nroCompClean !== '') {
        $obsComp = '[Comprobante: ' . $nroCompClean . ']';
    }

    $obsExtraClean = trim((string)($observacionesAdicionales ?? ''));
    if ($obsExtraClean !== '') {
        $obsComp = ($obsComp !== '') ? ($obsComp . ' ' . $obsExtraClean) : $obsExtraClean;
    }

    $obsActuales = trim((string)($pago['observaciones'] ?? ''));
    $obsFinal = $obsActuales;
    if ($obsComp !== '') {
        $obsFinal = ($obsFinal !== '') ? ($obsFinal . ' | ' . $obsComp) : $obsComp;
    }
    $lenObs = function_exists('mb_strlen') ? mb_strlen($obsFinal) : strlen($obsFinal);
    if ($lenObs > 255) {
        $obsFinal = (function_exists('mb_substr') ? mb_substr($obsFinal, 0, 252) : substr($obsFinal, 0, 252)) . '...';
    }

    $fechaPago = date('Y-m-d');

    // 5. Actualización atómica del pago a 'Pagado'
    $stmtUpdate = $pdo->prepare("
        UPDATE pagos 
        SET metodo_pago = :metodo,
            estado = 'Pagado',
            fecha_pago = :fecha_pago,
            id_usuario_registro = :id_usuario,
            observaciones = :observaciones
        WHERE id_pago = :id AND estado = 'Pendiente'
    ");
    $stmtUpdate->execute([
        ':metodo'        => $metodoPago,
        ':fecha_pago'    => $fechaPago,
        ':id_usuario'    => $idUsuarioSesion > 0 ? $idUsuarioSesion : null,
        ':observaciones' => $obsFinal !== '' ? $obsFinal : null,
        ':id'            => $idPago
    ]);

    if ($stmtUpdate->rowCount() === 0) {
        return [
            'success' => false,
            'code'    => 409,
            'message' => 'Conflicto de concurrencia: el pago fue procesado simultáneamente por otro usuario.'
        ];
    }

    return [
        'success' => true,
        'code'    => 200,
        'message' => 'Pago procesado exitosamente en caja.',
        'data'    => [
            'id_pago'             => $idPago,
            'id_cita'             => $pago['id_cita'] ? (int)$pago['id_cita'] : null,
            'nombre_cliente'      => (string)$pago['nombre_cliente'],
            'nombre_mascota'      => (string)$pago['nombre_mascota'],
            'nombre_servicio'     => (string)$pago['nombre_servicio'],
            'monto'               => $montoOficial,
            'monto_recibido'      => $montoRecibidoFinal,
            'vuelto'              => $vuelto,
            'metodo_pago'         => $metodoPago,
            'estado'              => 'Pagado',
            'fecha_pago'          => $fechaPago,
            'nro_comprobante'     => $nroCompClean,
            'comprobante_interno' => sprintf('PL-%s-%04d', substr($fechaPago, 0, 4), $idPago),
            'observaciones'       => $obsFinal
        ]
    ];
}
