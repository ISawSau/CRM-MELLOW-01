CREATE TABLE `saved_news` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`published_at` text NOT NULL,
	`decision` text,
	`note` text NOT NULL,
	`saved_at` text NOT NULL
);
