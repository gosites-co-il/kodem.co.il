-- Stage 4, pricing module: the stored price list.
-- Additive only: one new global table, seeded with the built-in plans
-- (DEFAULT_PRICING_PLANS in libs/contracts/src/lib/pricing.ts). No
-- existing table or row is touched; subscriptions keep their planId, and a
-- stored "enterprise" is read as "pro" in code. Re-running the seed is a
-- no-op (ON CONFLICT DO NOTHING), so prices edited later are never reset.

-- CreateTable
CREATE TABLE "PricingPlan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT NOT NULL DEFAULT '',
    "badge" TEXT,
    "ctaLabel" TEXT,
    "priceMonthly" INTEGER NOT NULL DEFAULT 0,
    "setupFee" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'ILS',
    "vatIncluded" BOOLEAN NOT NULL DEFAULT false,
    "features" JSONB NOT NULL DEFAULT '[]',
    "modules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "limits" JSONB NOT NULL DEFAULT '{}',
    "public" BOOLEAN NOT NULL DEFAULT false,
    "selfServe" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "paypalPlanId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PricingPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PricingPlan_active_public_position_idx" ON "PricingPlan"("active", "public", "position");

-- Seed
INSERT INTO "PricingPlan" ("id", "name", "tagline", "badge", "ctaLabel", "priceMonthly", "setupFee", "currency", "vatIncluded", "features", "modules", "limits", "public", "selfServe", "active", "position", "updatedAt") VALUES
  ('free', 'Free', 'להכיר את KODEM בלי התחייבות.', NULL, 'מתחילים בחינם', 0, 0, 'ILS', false,
   '["סוכן AI בעברית","CRM ותיבת שיחות","עד 2 חברי צוות"]'::jsonb,
   ARRAY['crm', 'conversations', 'knowledge', 'insights', 'digital_card']::TEXT[],
   '{"members":2,"events":500,"ai_requests":100,"workspaces":1}'::jsonb,
   false, true, true, 0, CURRENT_TIMESTAMP),
  ('beta', 'Beta', 'ללקוחות הבטא, חינם לתמיד.', NULL, NULL, 0, 0, 'ILS', false,
   '["כל המודולים","תודה שהייתם איתנו מההתחלה"]'::jsonb,
   ARRAY['crm', 'conversations', 'knowledge', 'insights', 'digital_card', 'campaign_manager', 'automation', 'external_ai']::TEXT[],
   '{"members":15,"events":50000,"ai_requests":5000,"workspaces":3}'::jsonb,
   false, false, true, 1, CURRENT_TIMESTAMP),
  ('starter', 'Starter', 'לעסק שרוצה להפסיק לאבד לידים.', NULL, 'מתחילים עם Starter', 39000, 99000, 'ILS', false,
   '["בוט AI מלא בעברית","לידים ללא הגבלה","CRM ופולו-אפים אוטומטיים","חיבור פייסבוק ואינסטגרם","דף נחיתה וכרטיס ביקור דיגיטלי","ניהול תורים"]'::jsonb,
   ARRAY['crm', 'conversations', 'knowledge', 'insights', 'digital_card', 'campaign_manager']::TEXT[],
   '{"members":5,"events":5000,"ai_requests":1000,"workspaces":1}'::jsonb,
   true, true, true, 2, CURRENT_TIMESTAMP),
  ('growth', 'Growth', 'לעסק שרוצה לדעת בדיוק מה עובד.', 'הכי משתלם', 'מתחילים עם Growth', 79000, 99000, 'ILS', false,
   '["כל מה שב-Starter","ניתוח משפך מכירות והמלצות AI","דשבורד ROAS: פייסבוק וגוגל","תובנות עסקיות שבועיות","2 דפי נחיתה","ייצור תכנים עם AI"]'::jsonb,
   ARRAY['crm', 'conversations', 'knowledge', 'insights', 'digital_card', 'campaign_manager', 'automation']::TEXT[],
   '{"members":15,"events":50000,"ai_requests":10000,"workspaces":3}'::jsonb,
   true, true, true, 3, CURRENT_TIMESTAMP),
  ('pro', 'Pro', 'לעסקים עם נפח גבוה ולסוכנויות.', NULL, 'מתחילים עם Pro', 149000, 99000, 'ILS', false,
   '["כל מה שב-Growth","אימון מכירות AI לצוות","5 דפי נחיתה ואתר תדמית","White Label לסוכנויות","אנליטיקס מלא לאתר"]'::jsonb,
   ARRAY['crm', 'conversations', 'knowledge', 'insights', 'digital_card', 'campaign_manager', 'automation', 'external_ai']::TEXT[],
   '{"members":null,"events":null,"ai_requests":null,"workspaces":null}'::jsonb,
   true, true, true, 4, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
