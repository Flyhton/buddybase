CREATE TABLE "account_devices" (
	"device_id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"device_name" text,
	"identity_ed25519_pub" text NOT NULL,
	"identity_x25519_pub" text NOT NULL,
	"identity_x25519_sig" text NOT NULL,
	"signed_prekey_id" bigint NOT NULL,
	"signed_prekey_pub" text NOT NULL,
	"signed_prekey_sig" text NOT NULL,
	"signed_prekey_created_at" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"last_seen_at" bigint NOT NULL,
	"revoked_at" bigint
);
--> statement-breakpoint
CREATE TABLE "device_one_time_prekeys" (
	"id" text PRIMARY KEY NOT NULL,
	"device_id" text NOT NULL,
	"prekey_id" bigint NOT NULL,
	"prekey_pub" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "encrypted_envelopes" (
	"id" text PRIMARY KEY NOT NULL,
	"room_id" text NOT NULL,
	"sender_account_id" text NOT NULL,
	"sender_device_id" text NOT NULL,
	"recipient_account_id" text NOT NULL,
	"recipient_device_id" text NOT NULL,
	"envelope_type" text NOT NULL,
	"message_id" text NOT NULL,
	"payload" text NOT NULL,
	"created_at" bigint NOT NULL,
	"expires_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_devices" ADD CONSTRAINT "account_devices_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_one_time_prekeys" ADD CONSTRAINT "device_one_time_prekeys_device_id_account_devices_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."account_devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "encrypted_envelopes" ADD CONSTRAINT "encrypted_envelopes_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "encrypted_envelopes" ADD CONSTRAINT "encrypted_envelopes_sender_account_id_accounts_id_fk" FOREIGN KEY ("sender_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "encrypted_envelopes" ADD CONSTRAINT "encrypted_envelopes_recipient_account_id_accounts_id_fk" FOREIGN KEY ("recipient_account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "encrypted_envelopes" ADD CONSTRAINT "encrypted_envelopes_recipient_device_id_account_devices_device_id_fk" FOREIGN KEY ("recipient_device_id") REFERENCES "public"."account_devices"("device_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_account_devices_account" ON "account_devices" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "device_one_time_prekeys_device_prekey_unique" ON "device_one_time_prekeys" USING btree ("device_id","prekey_id");--> statement-breakpoint
CREATE INDEX "idx_device_one_time_prekeys_device" ON "device_one_time_prekeys" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "idx_envelopes_recipient" ON "encrypted_envelopes" USING btree ("recipient_device_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_envelopes_expiry" ON "encrypted_envelopes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "encrypted_envelopes_recipient_message_unique" ON "encrypted_envelopes" USING btree ("recipient_device_id","message_id");