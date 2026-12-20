CREATE TYPE "public"."live_session_status" AS ENUM('LIVE', 'ENDED');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('LOCKED', 'PAID', 'EXPIRED', 'SHIPPED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."webhook_source" AS ENUM('META', 'WHATSAPP', 'RAZORPAY', 'SHIPROCKET');--> statement-breakpoint
CREATE TABLE "buyers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ig_scoped_id" text NOT NULL,
	"whatsapp_phone" varchar(20),
	"name" text,
	"default_address_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buyers_ig_scoped_id_unique" UNIQUE("ig_scoped_id"),
	CONSTRAINT "buyers_whatsapp_phone_unique" UNIQUE("whatsapp_phone")
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"code" varchar(32) NOT NULL,
	"title" text NOT NULL,
	"price_paise" integer NOT NULL,
	"stock_total" integer DEFAULT 1 NOT NULL,
	"stock_available" integer DEFAULT 1 NOT NULL,
	"image_url" text,
	CONSTRAINT "items_price_paise_nonneg" CHECK ("items"."price_paise" >= 0),
	CONSTRAINT "items_stock_total_nonneg" CHECK ("items"."stock_total" >= 0),
	CONSTRAINT "items_stock_available_bounds" CHECK ("items"."stock_available" >= 0 AND "items"."stock_available" <= "items"."stock_total")
);
--> statement-breakpoint
CREATE TABLE "live_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" "live_session_status" DEFAULT 'LIVE' NOT NULL,
	"active_item_id" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference_id" varchar(32) NOT NULL,
	"seller_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"platform_fee_paise" integer DEFAULT 0 NOT NULL,
	"status" "order_status" DEFAULT 'LOCKED' NOT NULL,
	"razorpay_payment_id" text,
	"awb_code" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_reference_id_unique" UNIQUE("reference_id"),
	CONSTRAINT "orders_razorpay_payment_id_unique" UNIQUE("razorpay_payment_id"),
	CONSTRAINT "orders_amount_paise_nonneg" CHECK ("orders"."amount_paise" >= 0),
	CONSTRAINT "orders_platform_fee_paise_nonneg" CHECK ("orders"."platform_fee_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sellers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auth_user_id" uuid NOT NULL,
	"business_name" text NOT NULL,
	"ig_user_id" text,
	"ig_access_token_enc" text,
	"razorpay_account_id" text,
	"pickup_pincode" varchar(6),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sellers_auth_user_id_unique" UNIQUE("auth_user_id"),
	CONSTRAINT "sellers_ig_user_id_unique" UNIQUE("ig_user_id")
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"event_id" text PRIMARY KEY NOT NULL,
	"source" "webhook_source" NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_seller_id_sellers_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."sellers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_active_item_id_items_id_fk" FOREIGN KEY ("active_item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_seller_id_sellers_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."sellers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "items_session_code_uq" ON "items" USING btree ("session_id","code");--> statement-breakpoint
CREATE INDEX "live_sessions_seller_status_idx" ON "live_sessions" USING btree ("seller_id","status");--> statement-breakpoint
CREATE INDEX "orders_seller_created_idx" ON "orders" USING btree ("seller_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_item_status_idx" ON "orders" USING btree ("item_id","status");--> statement-breakpoint
CREATE INDEX "orders_status_expires_idx" ON "orders" USING btree ("status","expires_at");