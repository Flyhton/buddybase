ALTER TABLE "rooms" ADD COLUMN "archived_at" bigint;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "archived_by" text;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_archived_by_accounts_id_fk" FOREIGN KEY ("archived_by") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;