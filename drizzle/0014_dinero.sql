CREATE TABLE `market_data` (
	`series` text NOT NULL,
	`date` text NOT NULL,
	`value` real NOT NULL,
	PRIMARY KEY(`series`, `date`)
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`period` text NOT NULL,
	`anchor` text NOT NULL,
	`scope` text NOT NULL,
	`category` text NOT NULL,
	`notify_days` integer,
	`active` integer NOT NULL,
	`updated_at` text NOT NULL
);
