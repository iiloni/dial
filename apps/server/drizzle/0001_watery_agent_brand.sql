CREATE TABLE "bags" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"coffee_id" uuid NOT NULL,
	"roast_date" date,
	"purchase_date" date,
	"opened_date" date,
	"initial_weight_grams" double precision NOT NULL,
	"remaining_weight_grams" double precision NOT NULL,
	"price_cents" integer,
	"currency" text NOT NULL,
	"status" text NOT NULL,
	"finished_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bags_bar_id_id_pk" PRIMARY KEY("bar_id","id"),
	CONSTRAINT "bags_weight" CHECK ("bags"."remaining_weight_grams" >= 0)
);
--> statement-breakpoint
CREATE TABLE "brewers" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"archetype" text NOT NULL,
	"default_basket_grams" double precision,
	"default_water_temp_c" double precision,
	"default_target_ratio" double precision,
	"extraction_factor_override" double precision,
	"is_default_for_archetype" boolean NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brewers_bar_id_id_pk" PRIMARY KEY("bar_id","id")
);
--> statement-breakpoint
CREATE TABLE "burr_zero_events" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"grinder_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"zero_offset_delta" double precision,
	"burr_label" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "burr_zero_events_bar_id_id_pk" PRIMARY KEY("bar_id","id"),
	CONSTRAINT "burr_zero_events_type_fields" CHECK (CASE event_type
        WHEN 'swap_burrs' THEN zero_offset_delta IS NULL
        WHEN 'adjust_zero' THEN burr_label IS NULL
        ELSE false
      END)
);
--> statement-breakpoint
CREATE TABLE "coffees" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"roaster" text,
	"origins" jsonb NOT NULL,
	"varietals" jsonb NOT NULL,
	"process" text,
	"process_note" text,
	"roast_level" text,
	"caffeine_class" text NOT NULL,
	"custom_caffeine_fraction" double precision,
	"tasting_notes" jsonb NOT NULL,
	"peak_start_days" integer,
	"peak_end_days" integer,
	"notes" text,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coffees_bar_id_id_pk" PRIMARY KEY("bar_id","id"),
	CONSTRAINT "coffees_caffeine_class" CHECK (("coffees"."caffeine_class" = 'custom') = ("coffees"."custom_caffeine_fraction" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "freeze_intervals" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"bag_id" uuid NOT NULL,
	"frozen_at" timestamp with time zone NOT NULL,
	"thawed_at" timestamp with time zone,
	"weight_grams" double precision NOT NULL,
	"thaw_share" double precision,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "freeze_intervals_bar_id_id_pk" PRIMARY KEY("bar_id","id"),
	CONSTRAINT "freeze_intervals_weight" CHECK ("freeze_intervals"."weight_grams" >= 0),
	CONSTRAINT "freeze_intervals_thaw" CHECK (("freeze_intervals"."thawed_at" IS NULL) = ("freeze_intervals"."thaw_share" IS NULL)
        AND ("freeze_intervals"."thawed_at" IS NULL OR "freeze_intervals"."thawed_at" >= "freeze_intervals"."frozen_at"))
);
--> statement-breakpoint
CREATE TABLE "grinders" (
	"bar_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"model" text,
	"burr_note" text,
	"scale_min" double precision NOT NULL,
	"scale_max" double precision NOT NULL,
	"scale_step" double precision NOT NULL,
	"scale_direction" text NOT NULL,
	"default_slow_fed" boolean NOT NULL,
	"is_default" boolean NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grinders_bar_id_id_pk" PRIMARY KEY("bar_id","id")
);
--> statement-breakpoint
ALTER TABLE "bags" ADD CONSTRAINT "bags_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bags" ADD CONSTRAINT "bags_bar_id_coffee_id_coffees_bar_id_id_fk" FOREIGN KEY ("bar_id","coffee_id") REFERENCES "public"."coffees"("bar_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brewers" ADD CONSTRAINT "brewers_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "burr_zero_events" ADD CONSTRAINT "burr_zero_events_bar_id_grinder_id_grinders_bar_id_id_fk" FOREIGN KEY ("bar_id","grinder_id") REFERENCES "public"."grinders"("bar_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coffees" ADD CONSTRAINT "coffees_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "freeze_intervals" ADD CONSTRAINT "freeze_intervals_bar_id_bag_id_bags_bar_id_id_fk" FOREIGN KEY ("bar_id","bag_id") REFERENCES "public"."bags"("bar_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grinders" ADD CONSTRAINT "grinders_bar_id_bars_id_fk" FOREIGN KEY ("bar_id") REFERENCES "public"."bars"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bags_bar_id_coffee_id_index" ON "bags" USING btree ("bar_id","coffee_id");--> statement-breakpoint
CREATE INDEX "burr_zero_events_bar_id_grinder_id_index" ON "burr_zero_events" USING btree ("bar_id","grinder_id");--> statement-breakpoint
CREATE INDEX "freeze_intervals_bar_id_bag_id_index" ON "freeze_intervals" USING btree ("bar_id","bag_id");