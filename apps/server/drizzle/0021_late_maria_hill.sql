ALTER TABLE "friendships" ADD COLUMN "paused_at" bigint;--> statement-breakpoint
ALTER TABLE "friendships" ADD COLUMN "voice_allowed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "friendships" ADD COLUMN "calls_allowed" boolean DEFAULT true NOT NULL;