CREATE TABLE "contact_taps" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"session_id" text NOT NULL,
	"visitor_hash" text NOT NULL,
	"path" text NOT NULL,
	"country" text,
	"city" text,
	"device" text,
	"browser" text,
	"locale" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "contact_taps_created_idx" ON "contact_taps" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "contact_taps_session_idx" ON "contact_taps" USING btree ("session_id");