CREATE TABLE `news_items` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`published_at` text NOT NULL,
	`decision` text
);
--> statement-breakpoint
CREATE INDEX `news_items_date_idx` ON `news_items` (`published_at`);