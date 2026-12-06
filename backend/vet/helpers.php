<?php
declare(strict_types=1);

/**
 * Pet Land — Helpers Compartidos del Módulo Veterinario
 * Funciones utilitarias reutilizables entre los endpoints del Panel Veterinario.
 * No incluir directamente como endpoint HTTP — solo para require_once interno.
 */

/**
 * Verifica si una mascota está autorizada para un profesional dado.
 * Una mascota está autorizada si el profesional tiene al menos una relación
 * médica con ella (cita, ficha clínica, tratamiento o receta).
 *
 * @param PDO $db            Conexión PDO activa.
 * @param int $idMascota     ID de la mascota a verificar.
 * @param int $idProfesional ID del profesional autenticado.
 * @return bool              true si está autorizado, false en caso contrario.
 */
function verificarMascotaAutorizada(PDO $db, int $idMascota, int $idProfesional): bool
{
    $stmt = $db->prepare("
        SELECT 1 FROM mascotas m
        WHERE m.id_mascota = :id_mascota
          AND (
              EXISTS (
                  SELECT 1 FROM citas c
                  WHERE c.id_mascota = m.id_mascota
                    AND c.id_profesional = :id_prof_cita
                    AND c.estado IN ('Pendiente', 'Confirmada', 'En atención', 'Completada')
              )
              OR EXISTS (
                  SELECT 1 FROM vacunas v
                  WHERE v.id_mascota = m.id_mascota
                    AND v.id_profesional = :id_prof_vac
              )
              OR EXISTS (
                  SELECT 1 FROM fichas_clinicas fc
                  WHERE fc.id_mascota = m.id_mascota
                    AND fc.id_profesional = :id_prof_ficha
              )
              OR EXISTS (
                  SELECT 1 FROM tratamientos t
                  WHERE t.id_mascota = m.id_mascota
                    AND t.id_profesional = :id_prof_trat
              )
              OR EXISTS (
                  SELECT 1 FROM recetas r
                  WHERE r.id_mascota = m.id_mascota
                    AND r.id_profesional = :id_prof_rec
              )
          )
        LIMIT 1
    ");

    $stmt->execute([
        ':id_mascota'    => $idMascota,
        ':id_prof_cita'  => $idProfesional,
        ':id_prof_vac'   => $idProfesional,
        ':id_prof_ficha' => $idProfesional,
        ':id_prof_trat'  => $idProfesional,
        ':id_prof_rec'   => $idProfesional,
    ]);

    return (bool) $stmt->fetchColumn();
}
