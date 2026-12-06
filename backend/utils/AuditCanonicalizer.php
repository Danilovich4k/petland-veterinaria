<?php
declare(strict_types=1);

namespace PetLand\Audit;

use InvalidArgumentException;

/**
 * Perfil Canónico Determinista Pet Land (subconjunto compatible con RFC 8785)
 * 
 * Diseñado y acotado específicamente para la bitácora de auditoría de identidad
 * de la Clínica Veterinaria Pet Land.
 * 
 * Delimitación de Alcance y Garantías Criptográficas (Fases 5.18.4 y 5.18.6):
 * - Este perfil está LIMITADO estrictamente a los campos, tipos y claves ASCII
 *   definidos para la tabla `auditoria_identidad`.
 * - Todas las claves canónicas son cadenas ASCII fijas en minúsculas, garantizando
 *   que la ordenación lexicográfica por valor escalar de byte coincida de forma exacta
 *   con el orden de unidades de código UTF-16 exigido por RFC 8785 §3.2.3.
 * - NO se declara compatibilidad universal con RFC 8785 para diccionarios con claves
 *   arbitrarias o caracteres fuera del Plano Básico Multilingüe (SMP).
 * - NO debe reutilizarse como serializador generalista de JSON sin una implementación
 *   completa y formalmente contrastada de todo el espectro de la norma RFC 8785.
 * - Los resultados deterministas dependen de mantener estrictamente inmutables los nombres
 *   de las claves, el tipado de los datos y las reglas de escape aquí implementadas.
 * - Validación UTF-8 Estricta (H-01): Rechaza explícitamente cualquier entrada
 *   que no sea UTF-8 válido mediante InvalidArgumentException, sin sustituciones ni conversiones silenciosas.
 * - Sin normalizaciones automáticas: No altera ni normaliza caracteres Unicode válidos (sin normalización NFC/NFD forzada).
 * - Tipado canónico estricto: enteros como números nativos, null como literal 'null',
 *   sin espacios fuera de cadenas, escapes estándar RFC 8785 y barras '/' sin escapar.
 */
class AuditCanonicalizer
{
    /**
     * Campos constitutivos del evento canónico en auditoria_identidad
     */
    public const CANONICAL_FIELDS = [
        'correlacion_id',
        'detalle_error',
        'email_anterior_enmascarado',
        'email_anterior_hash',
        'email_nuevo_enmascarado',
        'email_nuevo_hash',
        'fecha_creacion',
        'id_actor_ejecutor',
        'id_actor_solicitante',
        'id_cliente_afectado',
        'id_usuario_afectado',
        'ip_origen',
        'key_version',
        'motivo',
        'previous_hash',
        'referencia_doc_fisico',
        'resultado',
        'tipo_evento',
        'user_agent'
    ];

    /**
     * Normaliza y serializa un registro de evento de forma determinista y canónica.
     *
     * @param array<string, mixed> $eventData Datos del evento
     * @return string Representación JSON canónica
     * @throws InvalidArgumentException Si faltan campos requeridos o hay datos inválidos/no-UTF-8
     */
    public static function canonicalize(array $eventData): string
    {
        $normalized = [];

        foreach (self::CANONICAL_FIELDS as $field) {
            if (!array_key_exists($field, $eventData)) {
                $normalized[$field] = null;
                continue;
            }

            $val = $eventData[$field];

            if ($val === null) {
                $normalized[$field] = null;
            } elseif (is_int($val)) {
                $normalized[$field] = $val;
            } elseif (is_string($val) && ctype_digit($val) && (str_starts_with($field, 'id_') || $field === 'sequence_number')) {
                $normalized[$field] = (int)$val;
            } else {
                // Validación estricta de codificación UTF-8 (H-01 subsanado)
                // Se prohíbe cualquier conversión o sustitución silenciosa (RFC 8785 §3.1)
                $strVal = (string)$val;
                if (!self::isValidUtf8($strVal)) {
                    throw new InvalidArgumentException(
                        "Validación fallida en serialización canónica: El campo '$field' contiene una secuencia de bytes UTF-8 inválida o malformada."
                    );
                }
                $normalized[$field] = $strVal;
            }
        }

        // Ordenamiento alfabético estricto de claves por valor escalar ASCII (idéntico a UTF-16 code units para ASCII)
        ksort($normalized, SORT_STRING);

        // Generar JSON según perfil canónico compatible RFC 8785:
        // - JSON_UNESCAPED_SLASHES: No escapar '/'
        // - JSON_UNESCAPED_UNICODE: No escapar caracteres UTF-8
        // - JSON_PRESERVE_ZERO_FRACTION: Si hubiese números fraccionarios
        $json = json_encode($normalized, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);

        if ($json === false) {
            throw new InvalidArgumentException("Error al serializar canónicamente el evento: " . json_last_error_msg());
        }

        return $json;
    }

    /**
     * Valida si una cadena JSON dada cumple con el formato canónico esperado.
     */
    public static function isCanonical(string $json, array $originalData): bool
    {
        try {
            $expected = self::canonicalize($originalData);
            return hash_equals($expected, $json);
        } catch (\Throwable $e) {
            return false;
        }
    }

    /**
     * Valida estrictamente que una cadena sea UTF-8 válida.
     */
    public static function isValidUtf8(string $str): bool
    {
        if (function_exists('\mb_check_encoding')) {
            return \mb_check_encoding($str, 'UTF-8');
        }
        return @preg_match('//u', $str) === 1;
    }
}
