CREATE TABLE "family_settings" (
	"parent_account_id" text PRIMARY KEY NOT NULL,
	"waiting_room_min" integer DEFAULT 2 NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "totp_recovery_codes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "family_settings" ADD CONSTRAINT "family_settings_parent_account_id_accounts_id_fk" FOREIGN KEY ("parent_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;