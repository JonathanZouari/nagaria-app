-- Synthetic prices and limits from data/synthetic/catalog.json, for local work and dev only.
-- prices_approved_at stays empty: these prices were never approved by the carpenter.
insert into public.settings (hourly_rate, base_hours, hours_per_front_sqm, hours_per_drawer, markup_rate,
  waste_rate, vat_rate, range_rate, delivery_and_install, limits_mm)
values (150, 8, 1.5, 0.6, 0.3, 0.12, 0.18, 0.15, 900,
  '{"sliding": {"width": [1200, 4000], "height": [1800, 2800], "depth": [600, 700], "door_width": [600, 1200], "section_width": [250, 1200]}, "hinged": {"width": [400, 4000], "height": [1800, 2800], "depth": [400, 650], "door_width": [300, 600], "section_width": [250, 1200]}}');

insert into public.catalog_items
  (id, category, name, unit, price, material, color, thickness_mm, hardware_kind, tier)
values
  ('board-white-17', 'body', 'גוף מלמין לבן', 'sqm', 95, 'מלמין', 'לבן', 17, null, null),
  ('board-oak-17', 'body', 'גוף מלמין אלון', 'sqm', 125, 'מלמין', 'אלון', 17, null, null),
  ('board-walnut-17', 'body', 'גוף מלמין אגוז', 'sqm', 125, 'מלמין', 'אגוז', 17, null, null),
  ('back-white', 'back', 'גב לבן', 'sqm', 35, null, 'לבן', null, null, null),
  ('front-white', 'front', 'חזית מלמין לבן', 'sqm', 140, 'מלמין', 'לבן', null, null, null),
  ('front-oak', 'front', 'חזית מלמין אלון', 'sqm', 140, 'מלמין', 'אלון', null, null, null),
  ('front-walnut', 'front', 'חזית מלמין אגוז', 'sqm', 140, 'מלמין', 'אגוז', null, null, null),
  ('front-blue', 'front', 'חזית MDF צבוע כחול', 'sqm', 420, 'MDF צבוע', 'כחול', null, null, null),
  ('front-mirror', 'front', 'דלת מראה', 'sqm', 260, 'מראה', null, null, null, null),
  ('slide-basic', 'hardware', 'מנגנון דלת הזזה', 'unit', 450, null, null, null, 'sliding_door', 'basic'),
  ('hinge-basic', 'hardware', 'צירים לדלת', 'unit', 90, null, null, null, 'hinged_door', 'basic'),
  ('drawer-basic', 'hardware', 'מסילת מגירה', 'unit', 230, null, null, null, 'drawer', 'basic'),
  ('rail-basic', 'hardware', 'מוט תלייה', 'unit', 60, null, null, null, 'rail', 'basic'),
  ('slide-soft', 'hardware', 'מנגנון דלת הזזה, טריקה שקטה', 'unit', 680, null, null, null, 'sliding_door', 'soft'),
  ('hinge-soft', 'hardware', 'צירים לדלת, טריקה שקטה', 'unit', 150, null, null, null, 'hinged_door', 'soft'),
  ('drawer-soft', 'hardware', 'מסילת מגירה, טריקה שקטה', 'unit', 360, null, null, null, 'drawer', 'soft'),
  ('rail-soft', 'hardware', 'מוט תלייה, טריקה שקטה', 'unit', 60, null, null, null, 'rail', 'soft');
