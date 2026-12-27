-- Rediseño (D-136): la app deja el media buying. Se quitan clientes, briefs, creatividades,
-- facturas, gastos, horas, documentos y tests, todo lo de Meta y sus ajustes. Los contactos,
-- las notas, las tareas y los libros se quedan. La app hace una copia de seguridad de la
-- bóveda antes de aplicar esta migración.
--
-- Contactos: el cliente enlazado pasa a ser un campo de texto, «Empresa», con su nombre. El
-- id es el que le daría la siembra de serie (seededId), igual en todos los equipos.
INSERT OR IGNORE INTO `field_defs` (`id`, `entity`, `key`, `label`, `type`, `config`, `position`, `visible`, `required`, `system`, `created_at`, `updated_at`)
SELECT 'b1e86dae-8cf0-a02a-411c-f6f0436fde47', 'contacto', 'empresa', 'Empresa', 'text', '{}', MAX(`position`) + 1, 1, 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM `field_defs` WHERE `entity` = 'contacto' HAVING COUNT(*) > 0;--> statement-breakpoint
UPDATE `records` SET `data` = json_set(`data`,
  '$."' || (SELECT `id` FROM `field_defs` WHERE `entity` = 'contacto' AND `key` = 'empresa') || '"',
  (SELECT json_extract(c.`data`, '$."' || (SELECT `id` FROM `field_defs` WHERE `entity` = 'cliente' AND `key` = 'nombre') || '"')
   FROM `links` l JOIN `records` c ON c.`id` = l.`to_id`
   WHERE l.`from_id` = `records`.`id` AND l.`field_id` = (SELECT `id` FROM `field_defs` WHERE `entity` = 'contacto' AND `key` = 'cliente')
   ORDER BY l.`position` LIMIT 1))
WHERE `entity` = 'contacto'
  AND (SELECT `type` FROM `field_defs` WHERE `entity` = 'contacto' AND `key` = 'empresa') = 'text'
  AND json_extract(`data`, '$."' || (SELECT `id` FROM `field_defs` WHERE `entity` = 'contacto' AND `key` = 'empresa') || '"') IS NULL
  AND EXISTS (SELECT 1 FROM `links` l JOIN `records` c ON c.`id` = l.`to_id`
    WHERE l.`from_id` = `records`.`id` AND l.`field_id` = (SELECT `id` FROM `field_defs` WHERE `entity` = 'contacto' AND `key` = 'cliente'));--> statement-breakpoint
DELETE FROM `links` WHERE `from_id` IN (SELECT `id` FROM `records` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba')) OR `to_id` IN (SELECT `id` FROM `records` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba'));--> statement-breakpoint
DELETE FROM `search_fts` WHERE `record_id` IN (SELECT `id` FROM `records` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba'));--> statement-breakpoint
DELETE FROM `history` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba');--> statement-breakpoint
DELETE FROM `records` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba');--> statement-breakpoint
-- Campos de lo que se queda que enlazaban con lo quitado (y los resúmenes que los usan).
DELETE FROM `field_defs` WHERE `type` = 'rollup' AND json_extract(`config`, '$.relationField') IN (SELECT `id` FROM `field_defs` WHERE `type` = 'relation' AND json_extract(`config`, '$.target') IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba'));--> statement-breakpoint
DELETE FROM `links` WHERE `field_id` IN (SELECT `id` FROM `field_defs` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba') OR (`type` = 'relation' AND json_extract(`config`, '$.target') IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba')));--> statement-breakpoint
DELETE FROM `field_defs` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba') OR (`type` = 'relation' AND json_extract(`config`, '$.target') IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba'));--> statement-breakpoint
DELETE FROM `views` WHERE `entity` IN ('cliente','brief','creatividad','factura','gasto','hora','documento','prueba');--> statement-breakpoint
DELETE FROM `settings` WHERE `key` LIKE 'meta.%' OR `key` LIKE 'analysis.%' OR `key` LIKE 'gmail.%' OR `key` LIKE 'reports.%'
  OR `key` IN ('briefs.templates', 'mail.templates', 'timer.running', 'home.layout', 'home.cardsSeen')
  OR `key` IN ('data.seeded.cliente', 'data.seeded.brief', 'data.seeded.creatividad', 'data.seeded.factura', 'data.seeded.gasto', 'data.seeded.hora', 'data.seeded.documento', 'data.seeded.prueba');--> statement-breakpoint
-- Lo que ya no existe tampoco se sincroniza.
DELETE FROM `sync_outbox` WHERE `tbl` LIKE 'ad\_%' ESCAPE '\' OR `tbl` IN ('alert_events', 'creative_links', 'versions', 'fx_rates');--> statement-breakpoint
DELETE FROM `sync_rows` WHERE `tbl` LIKE 'ad\_%' ESCAPE '\' OR `tbl` IN ('alert_events', 'creative_links', 'versions', 'fx_rates');--> statement-breakpoint
DELETE FROM `fx_rates`;--> statement-breakpoint
DROP TABLE `ad_accounts`;--> statement-breakpoint
DROP TABLE `ad_action_types`;--> statement-breakpoint
DROP TABLE `ad_actions`;--> statement-breakpoint
DROP TABLE `ad_breakdowns`;--> statement-breakpoint
DROP TABLE `ad_creatives`;--> statement-breakpoint
DROP TABLE `ad_insights_daily`;--> statement-breakpoint
DROP TABLE `ad_jobs`;--> statement-breakpoint
DROP TABLE `ad_objects`;--> statement-breakpoint
DROP TABLE `ad_range_stats`;--> statement-breakpoint
DROP TABLE `alert_events`;--> statement-breakpoint
DROP TABLE `creative_links`;--> statement-breakpoint
DROP TABLE `versions`;
