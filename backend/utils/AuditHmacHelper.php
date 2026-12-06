<?php
declare(strict_types=1);

namespace PetLand\Audit;

use PDO;
use RuntimeException;
use InvalidArgumentException;
use Throwable;

require_once __DIR__ . '/AuditCanonicalizer.php';
require_once __DIR__ . '/AuditCheckpointManager.php';

/**
 * Gestor Integral de Integridad Criptográfica para auditoria_identidad
 * 
 * Implementación de referencia para Pet Land (Fases 5.18.4 y 5.18.6).
 * Utiliza el Perfil Canónico Determinista Pet Land (subconjunto compatible RFC 8785)
 * y encadenamiento HMAC-SHA-256 con protección de concurrencia a nivel de motor.
 */
class AuditHmacHelper
{
    public const GENESIS_PREVIOUS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';
    public const ADVISORY_LOCK_NAME = 'petland_audit_chain_lock';
    public const DEFAULT_LOCK_TIMEOUT_SECONDS = 10;

    /**
     * Inserta un evento de auditoría de identidad aplicando encadenamiento HMAC-SHA-256
     * con garantía estricta de bloqueo consultivo y liberación segura ante excepciones.
     *
     * @param PDO $pdo Conexión PDO activa (estrictamente no persistente)
     * @param array<string, mixed> $eventData Datos del evento a auditar
     * @param string $activeKeyVersion Versión de clave activa (ej. 'v1', 'v2')
     * @param array<string, string> $keyStore Almacén asociativo de claves ['v1' => 'hex...', 'v2' => 'hex...']
     * @param int $lockTimeout Timeout en segundos para la adquisición del bloqueo consultivo
     * @return array<string, mixed> Metadatos del registro insertado (id, entry_hash, previous_hash, canonical_json)
     * @throws RuntimeException Si falla el bloqueo, si la conexión es persistente o falla la inserción
     * @throws InvalidArgumentException Si faltan claves o parámetros inválidos
     */
    public static function appendEvent(
        PDO $pdo,
        array $eventData,
        string $activeKeyVersion,
        array $keyStore,
        int $lockTimeout = self::DEFAULT_LOCK_TIMEOUT_SECONDS
    ): array {
        // Guardrail H-03: Prohibir conexiones persistentes para evitar retención de bloqueos consultivos en el pool
        $isPersistent = false;
        try {
            $isPersistent = (bool)$pdo->getAttribute(PDO::ATTR_PERSISTENT);
        } catch (Throwable $attrEx) {
            // Driver no soporta consulta del atributo, asume no persistente
        }
        if ($isPersistent) {
            throw new RuntimeException(
                "Seguridad de Concurrencia (H-03): Se prohíbe el uso de conexiones PDO persistentes (ATTR_PERSISTENT) " .
                "en operaciones de auditoría HMAC para evitar riesgos de retención permanente de bloqueos consultivos."
            );
        }

        // Validar que la clave activa exista en el keystore
        if (!isset($keyStore[$activeKeyVersion]) || empty($keyStore[$activeKeyVersion])) {
            throw new InvalidArgumentException("La versión de clave activa '$activeKeyVersion' no existe en el keystore provisto.");
        }
        $secretKey = $keyStore[$activeKeyVersion];

        // 1. Adquisición obligatoria del bloqueo consultivo a nivel de MariaDB/MySQL
        $lockAcquired = false;
        $stmtLock = $pdo->prepare("SELECT GET_LOCK(?, ?)");
        $stmtLock->execute([self::ADVISORY_LOCK_NAME, $lockTimeout]);
        $lockResult = $stmtLock->fetchColumn();

        if ((int)$lockResult !== 1) {
            throw new RuntimeException("Timeout o denegación al adquirir el bloqueo consultivo '" . self::ADVISORY_LOCK_NAME . "'. Operación abortada para preservar la cadena.");
        }
        $lockAcquired = true;

        $inManagedTransaction = false;
        try {
            // 2. Control transaccional: Si no hay transacción activa externa, iniciar una propia
            if (!$pdo->inTransaction()) {
                $pdo->beginTransaction();
                $inManagedTransaction = true;
            }

            // 3. Obtener el último registro encadenado mediante bloqueo pesimista de fila (FOR UPDATE)
            $stmtLast = $pdo->query("SELECT id_auditoria, entry_hash FROM auditoria_identidad ORDER BY id_auditoria DESC LIMIT 1 FOR UPDATE");
            $lastRow = $stmtLast->fetch(PDO::FETCH_ASSOC);

            $previousHash = $lastRow ? $lastRow['entry_hash'] : self::GENESIS_PREVIOUS_HASH;

            // 4. Completar campos del evento con valores deterministas consistentes con MySQL
            $fullData = array_merge([
                'id_cliente_afectado'        => null,
                'id_actor_solicitante'       => null,
                'email_anterior_hash'        => null,
                'email_nuevo_hash'           => null,
                'referencia_doc_fisico'      => '',
                'motivo'                     => '',
                'resultado'                  => 'EXITOSO',
                'detalle_error'              => null,
            ], $eventData);

            $fullData['previous_hash'] = $previousHash;
            $fullData['key_version'] = $activeKeyVersion;

            if (empty($fullData['fecha_creacion'])) {
                $fullData['fecha_creacion'] = gmdate('Y-m-d H:i:s');
            }

            // 5. Serialización canónica determinista
            $canonicalJson = AuditCanonicalizer::canonicalize($fullData);

            // 6. Cálculo del HMAC-SHA-256
            $entryHash = hash_hmac('sha256', $canonicalJson, $secretKey);

            // 7. Inserción atómica en la tabla
            $stmtInsert = $pdo->prepare("
                INSERT INTO auditoria_identidad (
                    correlacion_id, tipo_evento, id_usuario_afectado, id_cliente_afectado,
                    id_actor_ejecutor, id_actor_solicitante, ip_origen, user_agent,
                    email_anterior_enmascarado, email_anterior_hash,
                    email_nuevo_enmascarado, email_nuevo_hash,
                    referencia_doc_fisico, motivo, resultado, detalle_error,
                    fecha_creacion, previous_hash, entry_hash, key_version
                ) VALUES (
                    :correlacion_id, :tipo_evento, :id_usuario_afectado, :id_cliente_afectado,
                    :id_actor_ejecutor, :id_actor_solicitante, :ip_origen, :user_agent,
                    :email_anterior_enmascarado, :email_anterior_hash,
                    :email_nuevo_enmascarado, :email_nuevo_hash,
                    :referencia_doc_fisico, :motivo, :resultado, :detalle_error,
                    :fecha_creacion, :previous_hash, :entry_hash, :key_version
                )
            ");

            $stmtInsert->execute([
                ':correlacion_id'             => $fullData['correlacion_id'],
                ':tipo_evento'                => $fullData['tipo_evento'],
                ':id_usuario_afectado'        => $fullData['id_usuario_afectado'],
                ':id_cliente_afectado'        => $fullData['id_cliente_afectado'] ?? null,
                ':id_actor_ejecutor'          => $fullData['id_actor_ejecutor'],
                ':id_actor_solicitante'       => $fullData['id_actor_solicitante'] ?? null,
                ':ip_origen'                  => $fullData['ip_origen'],
                ':user_agent'                 => $fullData['user_agent'],
                ':email_anterior_enmascarado' => $fullData['email_anterior_enmascarado'],
                ':email_anterior_hash'        => $fullData['email_anterior_hash'] ?? null,
                ':email_nuevo_enmascarado'    => $fullData['email_nuevo_enmascarado'],
                ':email_nuevo_hash'           => $fullData['email_nuevo_hash'] ?? null,
                ':referencia_doc_fisico'      => $fullData['referencia_doc_fisico'] ?? '',
                ':motivo'                     => $fullData['motivo'] ?? '',
                ':resultado'                  => $fullData['resultado'] ?? 'EXITOSO',
                ':detalle_error'              => $fullData['detalle_error'] ?? null,
                ':fecha_creacion'             => $fullData['fecha_creacion'],
                ':previous_hash'              => $previousHash,
                ':entry_hash'                 => $entryHash,
                ':key_version'                => $activeKeyVersion
            ]);

            $insertedId = (int)$pdo->lastInsertId();

            if ($inManagedTransaction) {
                $pdo->commit();
                $inManagedTransaction = false;
            }

            return [
                'id_auditoria'    => $insertedId,
                'previous_hash'   => $previousHash,
                'entry_hash'      => $entryHash,
                'key_version'     => $activeKeyVersion,
                'canonical_json'  => $canonicalJson
            ];
        } catch (Throwable $e) {
            if ($inManagedTransaction && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        } finally {
            // 8. Garantía absoluta de liberación de bloqueo consultivo ante cualquier ruta de salida
            if ($lockAcquired) {
                try {
                    $stmtUnlock = $pdo->prepare("SELECT RELEASE_LOCK(?)");
                    $stmtUnlock->execute([self::ADVISORY_LOCK_NAME]);
                } catch (Throwable $unlockEx) {
                    // Si la conexión se cerró, MariaDB libera automáticamente el candado
                }
            }
        }
    }

    /**
     * Verifica la integridad integral de la cadena de auditoría.
     *
     * @param PDO $pdo Conexión PDO
     * @param array<string, string> $keyStore Almacén de claves
     * @param array|null $externalAnchor Anclaje externo opcional
     * @param string|null $anchorSecretKey Clave del anclaje externo opcional
     * @return array Diagnóstico detallado
     */
    public static function verifyChain(PDO $pdo, array $keyStore, ?array $externalAnchor = null, ?string $anchorSecretKey = null): array
    {
        $stmt = $pdo->query("SELECT * FROM auditoria_identidad ORDER BY id_auditoria ASC");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $totalRecords = count($rows);
        $expectedPrevious = self::GENESIS_PREVIOUS_HASH;
        $errors = [];

        foreach ($rows as $index => $row) {
            $id = (int)$row['id_auditoria'];

            // 1. Verificación de continuidad en previous_hash
            if (!hash_equals($expectedPrevious, $row['previous_hash'])) {
                $errors[] = [
                    'id_auditoria' => $id,
                    'codigo'       => 'RUPTURA_CONTINUIDAD_CADENA',
                    'esperado'     => $expectedPrevious,
                    'encontrado'   => $row['previous_hash'],
                    'detalle'      => "El registro id=$id no enlaza con el hash previo esperado."
                ];
                break;
            }

            // 2. Verificación de existencia de clave para la versión
            $keyVer = $row['key_version'];
            if (!isset($keyStore[$keyVer]) || empty($keyStore[$keyVer])) {
                $errors[] = [
                    'id_auditoria' => $id,
                    'codigo'       => 'CLAVE_VERSION_NO_DISPONIBLE',
                    'key_version'  => $keyVer,
                    'detalle'      => "No se dispone de la clave secreta para la versión '$keyVer'."
                ];
                break;
            }
            $key = $keyStore[$keyVer];

            // 3. Serialización canónica determinista
            $canonicalJson = AuditCanonicalizer::canonicalize($row);

            // 4. Recálculo del HMAC
            $recalculatedHash = hash_hmac('sha256', $canonicalJson, $key);

            // 5. Comparación en tiempo constante
            if (!hash_equals($recalculatedHash, $row['entry_hash'])) {
                $errors[] = [
                    'id_auditoria' => $id,
                    'codigo'       => 'FIRMA_HMAC_INVALIDA_TAMPERING',
                    'esperado'     => $recalculatedHash,
                    'almacenado'   => $row['entry_hash'],
                    'detalle'      => "La firma HMAC del registro id=$id no coincide con los datos (posible adulteración)."
                ];
                break;
            }

            $expectedPrevious = $row['entry_hash'];
        }

        // 6. Verificación contra anclaje externo si se provee
        $anchorValidation = null;
        if ($externalAnchor !== null && $anchorSecretKey !== null && empty($errors)) {
            $anchorValidation = AuditCheckpointManager::verifyDatabaseAgainstCheckpoint($pdo, $externalAnchor, $anchorSecretKey);
            if (!$anchorValidation['valido']) {
                $errors[] = [
                    'codigo'  => 'FALLO_VERIFICACION_ANCLAJE_EXTERNO',
                    'detalle' => $anchorValidation['mensaje'],
                    'meta'    => $anchorValidation
                ];
            }
        }

        return [
            'es_integra'         => empty($errors),
            'total_registros'    => $totalRecords,
            'ultimo_entry_hash'  => !empty($rows) ? end($rows)['entry_hash'] : self::GENESIS_PREVIOUS_HASH,
            'errores'            => $errors,
            'anclaje_validacion' => $anchorValidation
        ];
    }
}
