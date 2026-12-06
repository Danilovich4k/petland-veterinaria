<?php
/**
 * Pet Land — Plantilla de Configuración de Base de Datos (Ejemplo)
 *
 * El archivo real `database.php` carga automáticamente las credenciales desde `.env`.
 * Este archivo muestra la estructura esperada con valores ficticios de referencia.
 */

date_default_timezone_set('America/Santiago');

$dbHost    = getenv('DB_HOST') ?: '127.0.0.1';
$dbPort    = getenv('DB_PORT') ?: '3306';
$dbName    = getenv('DB_NAME') ?: 'petland_ejemplo';
$dbUser    = getenv('DB_USER') ?: 'usuario_ejemplo';
$dbPass    = getenv('DB_PASS') ?: 'contrasena_ejemplo';
$dbCharset = 'utf8mb4';

$dsn = "mysql:host={$dbHost};port={$dbPort};dbname={$dbName};charset={$dbCharset}";

$pdoOptions = [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
];

// Ejemplo de instanciación:
// $pdo = new PDO($dsn, $dbUser, $dbPass, $pdoOptions);
