ALTER TABLE "rooms" ADD COLUMN "paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "waiting_room_min" integer DEFAULT 2 NOT NULL;