CREATE TABLE "game_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"day" text NOT NULL,
	"game_id" text NOT NULL,
	"display_name" text NOT NULL,
	"seconds" bigint DEFAULT 0 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "screen_time_rules" ADD COLUMN "game_tracking_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "game_usage" ADD CONSTRAINT "game_usage_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "game_usage_account_day_game_unique" ON "game_usage" USING btree ("account_id","day","game_id");--> statement-breakpoint
CREATE INDEX "idx_game_usage_account_day" ON "game_usage" USING btree ("account_id","day");