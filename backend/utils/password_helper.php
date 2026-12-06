<?php
declare(strict_types=1);

/**
 * Pet Land — Validador Oficial y Motor Criptográfico Centralizado (H-07 y Argon2id)
 *
 * Responsabilidades:
 * 1. Validación de la Política H-07 (8 a 128 caracteres, mayúscula, minúscula, dígito, símbolo).
 * 2. Generación determinista y segura de hashes Argon2id (Fase 5.17.13.5.1).
 * 3. Verificación polimórfica de contraseñas (Argon2id y Bcrypt coexistentes).
 * 4. Identificación segura de algoritmos para mitigación del truncamiento histórico de Bcrypt.
 */

// Parámetros canónicos de Argon2id aprobados para Pet Land (Fase 5.17.13.5)
const PETLAND_ARGON2ID_MEMORY_COST = 65536; // 64 MiB
const PETLAND_ARGON2ID_TIME_COST   = 4;     // 4 iteraciones
const PETLAND_ARGON2ID_THREADS     = 1;     // 1 hilo de ejecución

/**
 * Validador Oficial de Política de Contraseñas (H-07)
 *
 * @param string $password Contraseña en texto claro a evaluar.
 * @return string|null Retorna null si cumple la política, o un mensaje de error descriptivo si no la cumple.
 */
function validarPoliticaPassword(string $password): ?string
{
    if (trim($password) === '') {
        return 'La contraseña no puede estar vacía ni compuesta solo por espacios.';
    }

    $len = function_exists('mb_strlen') ? mb_strlen($password, 'UTF-8') : strlen($password);
    if ($len < 8 || $len > 128) {
        return 'La contraseña debe tener entre 8 y 128 caracteres.';
    }

    if (!preg_match('/[A-Z]/', $password) ||
        !preg_match('/[a-z]/', $password) ||
        !preg_match('/[0-9]/', $password) ||
        !preg_match('/[^A-Za-z0-9]/', $password)) {
        return 'La contraseña debe incluir al menos una mayúscula, una minúscula, un número y un carácter especial.';
    }

    return null;
}

/**
 * Obtiene los parámetros canónicos de configuración de Argon2id.
 * Comprueba que el algoritmo esté disponible en el entorno PHP actual.
 * Prohíbe expresamente cualquier degradación silenciosa a algoritmos más débiles.
 *
 * @return array{memory_cost: int, time_cost: int, threads: int}
 * @throws RuntimeException Si Argon2id no está soportado en la instalación de PHP.
 */
function obtenerParametrosArgon2id(): array
{
    if (!defined('PASSWORD_ARGON2ID') || !in_array('argon2id', password_algos(), true)) {
        throw new RuntimeException('El algoritmo criptográfico Argon2id no se encuentra disponible en la instalación actual de PHP.');
    }

    return [
        'memory_cost' => PETLAND_ARGON2ID_MEMORY_COST,
        'time_cost'   => PETLAND_ARGON2ID_TIME_COST,
        'threads'     => PETLAND_ARGON2ID_THREADS,
    ];
}

/**
 * Genera un hash criptográfico mediante Argon2id con parámetros centralizados.
 * Aplica la política H-07 antes de hashear a menos que se indique explícitamente omisión.
 *
 * @param string $password Contraseña en texto claro a procesar.
 * @param bool $validarPolitica Indica si se debe exigir validación H-07 previa.
 * @return string Hash seguro generado (longitud ~96-97 caracteres).
 * @throws InvalidArgumentException Si la contraseña viola la política H-07.
 * @throws RuntimeException Si ocurre un error en la función criptográfica o Argon2id no está disponible.
 */
function hashPasswordSeguro(string $password, bool $validarPolitica = true): string
{
    if ($validarPolitica) {
        $errorPolitica = validarPoliticaPassword($password);
        if ($errorPolitica !== null) {
            throw new InvalidArgumentException($errorPolitica);
        }
    }

    $opciones = obtenerParametrosArgon2id();
    $hash = password_hash($password, PASSWORD_ARGON2ID, $opciones);

    if (!is_string($hash) || $hash === '' || strpos($hash, '$argon2id$') !== 0) {
        throw new RuntimeException('Error crítico: La generación del hash criptográfico Argon2id falló.');
    }

    return $hash;
}

/**
 * Verifica una contraseña contra su hash de forma segura y polimórfica.
 * Admite tanto hashes históricos Bcrypt ($2y$) como nuevos hashes Argon2id ($argon2id$).
 * Maneja de forma segura hashes vacíos, nulos o con formatos corruptos sin lanzar excepciones.
 * NO realiza auto-rehash ni modifica el valor almacenado en base de datos.
 *
 * @param string $password Contraseña en texto plano a verificar.
 * @param string|null $hash Hash almacenado en base de datos.
 * @return bool True si la contraseña coincide con el hash; false en caso contrario.
 */
function verificarPasswordSeguro(string $password, ?string $hash): bool
{
    if ($password === '' || $hash === null || $hash === '') {
        return false;
    }

    try {
        return password_verify($password, $hash);
    } catch (Throwable $e) {
        error_log('[PetLand Security Alert]: Excepción al verificar hash de contraseña: ' . $e->getMessage());
        return false;
    }
}

/**
 * Determina si un hash almacenado corresponde al algoritmo moderno Argon2id.
 * Permite bifurcar flujos de actualización de perfiles protegiendo contra el truncamiento de Bcrypt.
 *
 * @param string|null $hash Hash a inspeccionar.
 * @return bool True si el hash fue generado con Argon2id; false si es Bcrypt u otro formato.
 */
function esHashArgon2id(?string $hash): bool
{
    if ($hash === null || $hash === '') {
        return false;
    }

    return (strpos($hash, '$argon2id$') === 0);
}

/**
 * Genera una contraseña provisoria impredecible (CSPRNG) que satisface estrictamente la política H-07.
 * Utilizada para alta presencial en recepción y agendamiento sin tutor previo.
 *
 * @return string Contraseña aleatoria de alta entropía que cumple H-07.
 */
function generarPasswordProvisoriaSegura(): string
{
    $entropy = bin2hex(random_bytes(12));
    return 'PL@' . $entropy . 'X1!';
}
