<?php
declare(strict_types=1);

namespace PetLand\Audit;

use PDO;
use RuntimeException;
use InvalidArgumentException;

/**
 * Gestor de Anclajes Externos (Checkpoints / Witnesses)
 * Protege contra truncamientos de cola y restauraciones no autorizadas de backups.
 */
class AuditCheckpointManager
{
    public const CHECKPOINT_VERSION = 'v1';

    /**
     * Genera un nuevo checkpoint firmado para el estado actual de la bitácora.
     */
    public static function createCheckpoint(PDO $pdo, string $anchorSecretKey, ?string $checkpointId = null): array
    {
        $stmt = $pdo->query("SELECT id_auditoria, entry_hash, fecha_creacion FROM auditoria_identidad ORDER BY id_auditoria DESC LIMIT 1");
        $lastRow = $stmt->fetch(PDO::FETCH_ASSOC);

        $stmtCount = $pdo->query("SELECT COUNT(*) FROM auditoria_identidad");
        $totalCount = (int)$stmtCount->fetchColumn();

        $lastId = $lastRow ? (int)$lastRow['id_auditoria'] : 0;
        $lastHash = $lastRow ? $lastRow['entry_hash'] : str_repeat('0', 64);

        if ($checkpointId === null) {
            $checkpointId = 'CHK-PL-' . gmdate('YmdHis') . '-' . bin2hex(random_bytes(4));
        }

        $timestampUtc = gmdate('Y-m-d\TH:i:s\Z');

        $checkpointData = [
            'checkpoint_id'       => $checkpointId,
            'checkpoint_version'  => self::CHECKPOINT_VERSION,
            'last_entry_hash'     => $lastHash,
            'last_id_auditoria'   => $lastId,
            'timestamp_utc'       => $timestampUtc,
            'total_records_count' => $totalCount
        ];

        // Serializar canónicamente los campos del anclaje
        ksort($checkpointData, SORT_STRING);
        $canonicalPayload = json_encode($checkpointData, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        $signature = hash_hmac('sha256', $canonicalPayload, $anchorSecretKey);

        $checkpointData['anchor_signature'] = $signature;

        return $checkpointData;
    }

    /**
     * Valida la firma criptográfica propia del checkpoint.
     */
    public static function verifyCheckpointSignature(array $checkpoint, string $anchorSecretKey): bool
    {
        if (!isset($checkpoint['anchor_signature'])) {
            return false;
        }

        $storedSig = $checkpoint['anchor_signature'];
        $copy = $checkpoint;
        unset($copy['anchor_signature']);

        ksort($copy, SORT_STRING);
        $canonicalPayload = json_encode($copy, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $expectedSig = hash_hmac('sha256', $canonicalPayload, $anchorSecretKey);

        return hash_equals($expectedSig, $storedSig);
    }

    /**
     * Valida el estado de la base de datos contra un anclaje externo.
     * Retorna array con diagnóstico detallado.
     */
    public static function verifyDatabaseAgainstCheckpoint(PDO $pdo, array $checkpoint, string $anchorSecretKey): array
    {
        // 1. Validar autenticidad del anclaje
        if (!self::verifyCheckpointSignature($checkpoint, $anchorSecretKey)) {
            return [
                'valido'     => false,
                'codigo'     => 'FIRMA_ANCLAJE_INVALIDA',
                'mensaje'    => 'La firma criptográfica del anclaje externo fue adulterada o no corresponde a la clave.'
            ];
        }

        // 2. Consultar último registro de la base de datos
        $stmt = $pdo->query("SELECT id_auditoria, entry_hash FROM auditoria_identidad ORDER BY id_auditoria DESC LIMIT 1");
        $lastDbRow = $stmt->fetch(PDO::FETCH_ASSOC);

        $stmtCount = $pdo->query("SELECT COUNT(*) FROM auditoria_identidad");
        $totalDbCount = (int)$stmtCount->fetchColumn();

        $currentDbLastId = $lastDbRow ? (int)$lastDbRow['id_auditoria'] : 0;
        $currentDbLastHash = $lastDbRow ? $lastDbRow['entry_hash'] : str_repeat('0', 64);

        $anchorLastId = (int)$checkpoint['last_id_auditoria'];
        $anchorLastHash = (string)$checkpoint['last_entry_hash'];
        $anchorTotalCount = (int)$checkpoint['total_records_count'];

        // Caso A: La base tiene menos registros que el anclaje -> Truncamiento / Rollback severo
        if ($currentDbLastId < $anchorLastId || $totalDbCount < $anchorTotalCount) {
            return [
                'valido'       => false,
                'codigo'       => 'TRUNCAMIENTO_O_ROLLBACK_DETECTADO',
                'mensaje'      => 'La base de datos contiene menos registros que el anclaje certificado externo.',
                'id_db'        => $currentDbLastId,
                'id_anclaje'   => $anchorLastId,
                'count_db'     => $totalDbCount,
                'count_anclaje'=> $anchorTotalCount
            ];
        }

        // Caso B: Buscar el registro correspondiente al checkpoint en la base de datos
        if ($anchorLastId > 0) {
            $stmtSearch = $pdo->prepare("SELECT id_auditoria, entry_hash FROM auditoria_identidad WHERE id_auditoria = ?");
            $stmtSearch->execute([$anchorLastId]);
            $anchorMatchedRow = $stmtSearch->fetch(PDO::FETCH_ASSOC);

            if (!$anchorMatchedRow) {
                return [
                    'valido'   => false,
                    'codigo'   => 'REGISTRO_ANCLAJE_INEXISTENTE',
                    'mensaje'  => "El registro con id_auditoria=$anchorLastId no existe en la base de datos actual."
                ];
            }

            if (!hash_equals($anchorLastHash, $anchorMatchedRow['entry_hash'])) {
                return [
                    'valido'       => false,
                    'codigo'       => 'DESINCRONIZACION_HASH_EN_ANCLAJE',
                    'mensaje'      => "El hash del registro id_auditoria=$anchorLastId en BD difiere del certificado en el anclaje.",
                    'hash_db'      => $anchorMatchedRow['entry_hash'],
                    'hash_anclaje' => $anchorLastHash
                ];
            }
        }

        // Si currentDbLastId > anchorLastId, la bitácora ha avanzado legítimamente desde el último anclaje
        $recordsSinceAnchor = $currentDbLastId - $anchorLastId;

        return [
            'valido'                => true,
            'codigo'                => 'ANCLAJE_VALIDADO_OK',
            'mensaje'               => 'La base de datos satisface y preserva el estado del anclaje externo certificado.',
            'registros_posteriores' => $recordsSinceAnchor,
            'id_anclaje'            => $anchorLastId
        ];
    }
}

