<?php
declare(strict_types=1);

/**
 * Pet Land — Utilidades de Validación y Formateo de RUT Chileno
 * Centraliza las funciones del algoritmo Módulo 11 y formateo canónico.
 */

if (!function_exists('validarRutChileno')) {
    /**
     * Valida si un RUT chileno es matemáticamente correcto mediante Módulo 11.
     * Acepta RUT con o sin puntos, con o sin guion, y minúscula 'k'.
     */
    function validarRutChileno(string $rut): bool {
        $clean = strtoupper(preg_replace('/[^0-9K]/i', '', $rut));
        if (strlen($clean) < 8 || strlen($clean) > 9) {
            return false;
        }

        $cuerpo = substr($clean, 0, -1);
        $dv = substr($clean, -1);

        if (!ctype_digit($cuerpo)) {
            return false;
        }

        $suma = 0;
        $multiplo = 2;
        for ($i = strlen($cuerpo) - 1; $i >= 0; $i--) {
            $suma += ((int)$cuerpo[$i]) * $multiplo;
            $multiplo = ($multiplo === 7) ? 2 : $multiplo + 1;
        }

        $resto = 11 - ($suma % 11);
        $dvEsperado = ($resto === 11) ? '0' : (($resto === 10) ? 'K' : (string)$resto);

        return ($dv === $dvEsperado);
    }
}

if (!function_exists('formatearRutChileno')) {
    /**
     * Formatea un RUT a su representación canónica chilena: XX.XXX.XXX-X
     */
    function formatearRutChileno(string $rut): string {
        $clean = strtoupper(preg_replace('/[^0-9K]/i', '', $rut));
        if (strlen($clean) < 2) {
            return $clean;
        }
        $cuerpo = substr($clean, 0, -1);
        $dv = substr($clean, -1);
        $cuerpoFormateado = number_format((float)$cuerpo, 0, '', '.');
        return "{$cuerpoFormateado}-{$dv}";
    }
}

if (!function_exists('limpiarRutChileno')) {
    /**
     * Limpia un RUT dejando únicamente dígitos numéricos y la letra K en mayúscula.
     */
    function limpiarRutChileno(string $rut): string {
        return strtoupper(preg_replace('/[^0-9K]/i', '', $rut));
    }
}
