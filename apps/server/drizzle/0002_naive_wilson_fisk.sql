CREATE TABLE "brew_logs" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"logged_by" text,
	"brewed_at" timestamp with time zone NOT NULL,
	"bag_id" uuid NOT NULL,
	"coffee_id" uuid NOT NULL,
	"grinder_id" uuid,
	"brewer_id" uuid NOT NULL,
	"archetype" text NOT NULL,
	"previous_brew_id" uuid,
	"ground_frozen" boolean NOT NULL,
	"freeze_interval_id" uuid,
	"deducted_grams" double precision NOT NULL,
	"temperature_mode" text NOT NULL,
	"drink_style" text NOT NULL,
	"drink_style_custom" text,
	"dose_grams" double precision NOT NULL,
	"grind_setting" double precision,
	"slow_fed" boolean NOT NULL,
	"water_temp_c" double precision,
	"yield_grams" double precision,
	"water_weight_grams" double precision,
	"ice_weight_grams" double precision,
	"dilution_water_grams" double precision,
	"pre_infusion_seconds" double precision,
	"brew_time_seconds" double precision,
	"steep_time_seconds" double precision,
	"pressure_note" text,
	"extraction_params" jsonb,
	"taste_bucket" text,
	"rating" integer,
	"notes" text,
	"guided_step" integer,
	"guided_recommendation" jsonb,
	"guided_accepted" boolean,
	"snapshot_coffee_name" text NOT NULL,
	"snapshot_roaster" text,
	"snapshot_grinder_name" text,
	"snapshot_brewer_name" text NOT NULL,
	"snapshot_effective_age_days" double precision,
	"snapshot_days_since_opened" integer,
	"snapshot_cost_cents" double precision,
	"snapshot_estimated_caffeine_mg" integer NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brew_logs_bar_id_id_pk" PRIMARY KEY("bar_id","id"),
	CONSTRAINT "brew_logs_deducted" CHECK ("brew_logs"."deducted_grams" >= 0
        AND ("brew_logs"."deleted_at" IS NULL OR "brew_logs"."deducted_grams" = 0)),
	CONSTRAINT "brew_logs_frozen" CHECK ("brew_logs"."freeze_interval_id" IS NULL OR "brew_logs"."ground_frozen"),
	CONSTRAINT "brew_logs_drink_style" CHECK ("brew_logs"."drink_style_custom" IS NULL OR "brew_logs"."drink_style" = 'custom')
);
--> statement-breakpoint
CREATE TABLE "caffeine_entries" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"brew_log_id" uuid,
	"consumed_at" timestamp with time zone NOT NULL,
	"label" text NOT NULL,
	"caffeine_mg" integer NOT NULL,
	"servings" double precision NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "caffeine_entries_bar_id_id_pk" PRIMARY KEY("bar_id","id"),
	CONSTRAINT "caffeine_entries_brew" CHECK (CASE "caffeine_entries"."source"
        WHEN 'brew' THEN "caffeine_entries"."brew_log_id" IS NOT NULL AND "caffeine_entries"."brew_log_id" = "caffeine_entries"."id"
        ELSE "caffeine_entries"."brew_log_id" IS NULL
      END)
);
--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_logged_by_user_id_fk" FOREIGN KEY ("logged_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_bar_id_bag_id_bags_bar_id_id_fk" FOREIGN KEY ("bar_id","bag_id") REFERENCES "public"."bags"("bar_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_bar_id_coffee_id_coffees_bar_id_id_fk" FOREIGN KEY ("bar_id","coffee_id") REFERENCES "public"."coffees"("bar_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_bar_id_grinder_id_grinders_bar_id_id_fk" FOREIGN KEY ("bar_id","grinder_id") REFERENCES "public"."grinders"("bar_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_bar_id_brewer_id_brewers_bar_id_id_fk" FOREIGN KEY ("bar_id","brewer_id") REFERENCES "public"."brewers"("bar_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_freeze_interval_id_fk" FOREIGN KEY ("bar_id","freeze_interval_id") REFERENCES "public"."freeze_intervals"("bar_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brew_logs" ADD CONSTRAINT "brew_logs_bar_id_previous_brew_id_brew_logs_bar_id_id_fk" FOREIGN KEY ("bar_id","previous_brew_id") REFERENCES "public"."brew_logs"("bar_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caffeine_entries" ADD CONSTRAINT "caffeine_entries_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caffeine_entries" ADD CONSTRAINT "caffeine_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "caffeine_entries" ADD CONSTRAINT "caffeine_entries_bar_id_brew_log_id_brew_logs_bar_id_id_fk" FOREIGN KEY ("bar_id","brew_log_id") REFERENCES "public"."brew_logs"("bar_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "brew_logs_bar_id_bag_id_index" ON "brew_logs" USING btree ("bar_id","bag_id");--> statement-breakpoint
CREATE INDEX "brew_logs_bar_id_coffee_id_index" ON "brew_logs" USING btree ("bar_id","coffee_id");--> statement-breakpoint
CREATE INDEX "brew_logs_bar_id_grinder_id_index" ON "brew_logs" USING btree ("bar_id","grinder_id");--> statement-breakpoint
CREATE INDEX "brew_logs_bar_id_brewer_id_index" ON "brew_logs" USING btree ("bar_id","brewer_id");--> statement-breakpoint
CREATE INDEX "brew_logs_bar_id_freeze_interval_id_index" ON "brew_logs" USING btree ("bar_id","freeze_interval_id");--> statement-breakpoint
CREATE INDEX "brew_logs_bar_id_previous_brew_id_index" ON "brew_logs" USING btree ("bar_id","previous_brew_id");--> statement-breakpoint
CREATE INDEX "brew_logs_logged_by_index" ON "brew_logs" USING btree ("logged_by");--> statement-breakpoint
CREATE INDEX "caffeine_entries_bar_id_brew_log_id_index" ON "caffeine_entries" USING btree ("bar_id","brew_log_id");--> statement-breakpoint
CREATE INDEX "caffeine_entries_user_id_index" ON "caffeine_entries" USING btree ("user_id");