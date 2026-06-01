-- Seed metadata-only item intents for ShelfProof Deal Brain.
-- This migration inserts shopping intents only. It does not insert deals or prices.

with seed_data (
  intent_key,
  display_name,
  category,
  subcategory,
  priority_score,
  seasonal_tags,
  military_relevant,
  household_relevant
) as (
  values
    -- grocery_staple (16)
    ('eggs', 'Eggs', 'grocery_staple', 'dairy_eggs', 0.95, array[]::text[], true, true),
    ('milk', 'Milk', 'grocery_staple', 'dairy', 0.93, array[]::text[], true, true),
    ('bread', 'Bread', 'grocery_staple', 'bakery', 0.92, array[]::text[], true, true),
    ('butter', 'Butter', 'grocery_staple', 'dairy', 0.88, array[]::text[], true, true),
    ('cheese', 'Cheese', 'grocery_staple', 'dairy', 0.88, array[]::text[], true, true),
    ('rice', 'Rice', 'grocery_staple', 'pantry', 0.90, array[]::text[], true, true),
    ('pasta', 'Pasta', 'grocery_staple', 'pantry', 0.88, array[]::text[], true, true),
    ('cereal', 'Cereal', 'grocery_staple', 'breakfast', 0.85, array[]::text[], true, true),
    ('oatmeal', 'Oatmeal', 'grocery_staple', 'breakfast', 0.84, array[]::text[], true, true),
    ('coffee', 'Coffee', 'grocery_staple', 'beverages', 0.84, array[]::text[], true, true),
    ('bottled_water', 'Bottled Water', 'grocery_staple', 'beverages', 0.86, array[]::text[], true, true),
    ('juice', 'Juice', 'grocery_staple', 'beverages', 0.82, array[]::text[], true, true),
    ('flour', 'Flour', 'grocery_staple', 'baking', 0.83, array[]::text[], true, true),
    ('sugar', 'Sugar', 'grocery_staple', 'baking', 0.82, array[]::text[], true, true),
    ('cooking_oil', 'Cooking Oil', 'grocery_staple', 'pantry', 0.86, array[]::text[], true, true),
    ('peanut_butter', 'Peanut Butter', 'grocery_staple', 'pantry', 0.84, array[]::text[], true, true),

    -- meat_protein (11)
    ('chicken_breast', 'Chicken Breast', 'meat_protein', 'poultry', 0.92, array[]::text[], true, true),
    ('chicken_thighs', 'Chicken Thighs', 'meat_protein', 'poultry', 0.90, array[]::text[], true, true),
    ('ground_beef', 'Ground Beef', 'meat_protein', 'beef', 0.91, array[]::text[], true, true),
    ('steak', 'Steak', 'meat_protein', 'beef', 0.79, array[]::text[], false, true),
    ('pork_chops', 'Pork Chops', 'meat_protein', 'pork', 0.82, array[]::text[], false, true),
    ('bacon', 'Bacon', 'meat_protein', 'pork', 0.80, array[]::text[], false, true),
    ('sausage', 'Sausage', 'meat_protein', 'pork', 0.79, array[]::text[], false, true),
    ('hot_dogs', 'Hot Dogs', 'meat_protein', 'prepared_meat', 0.74, array['summer']::text[], false, true),
    ('deli_meat', 'Deli Meat', 'meat_protein', 'prepared_meat', 0.78, array[]::text[], false, true),
    ('salmon', 'Salmon', 'meat_protein', 'seafood', 0.76, array[]::text[], false, true),
    ('shrimp', 'Shrimp', 'meat_protein', 'seafood', 0.74, array[]::text[], false, true),

    -- produce (10)
    ('bananas', 'Bananas', 'produce', 'fruit', 0.90, array[]::text[], true, true),
    ('apples', 'Apples', 'produce', 'fruit', 0.88, array[]::text[], true, true),
    ('oranges', 'Oranges', 'produce', 'fruit', 0.85, array[]::text[], true, true),
    ('strawberries', 'Strawberries', 'produce', 'fruit', 0.77, array['spring']::text[], false, true),
    ('grapes', 'Grapes', 'produce', 'fruit', 0.76, array[]::text[], false, true),
    ('potatoes', 'Potatoes', 'produce', 'vegetable', 0.86, array[]::text[], true, true),
    ('onions', 'Onions', 'produce', 'vegetable', 0.84, array[]::text[], true, true),
    ('tomatoes', 'Tomatoes', 'produce', 'vegetable', 0.81, array[]::text[], false, true),
    ('lettuce', 'Lettuce', 'produce', 'vegetable', 0.79, array[]::text[], false, true),
    ('avocados', 'Avocados', 'produce', 'fruit', 0.74, array[]::text[], false, true),

    -- household_essential (10)
    ('toilet_paper', 'Toilet Paper', 'household_essential', 'paper_goods', 0.93, array[]::text[], true, true),
    ('paper_towels', 'Paper Towels', 'household_essential', 'paper_goods', 0.91, array[]::text[], true, true),
    ('trash_bags', 'Trash Bags', 'household_essential', 'cleaning', 0.88, array[]::text[], true, true),
    ('laundry_detergent', 'Laundry Detergent', 'household_essential', 'laundry', 0.90, array[]::text[], true, true),
    ('dish_soap', 'Dish Soap', 'household_essential', 'cleaning', 0.86, array[]::text[], true, true),
    ('dishwasher_pods', 'Dishwasher Pods', 'household_essential', 'cleaning', 0.84, array[]::text[], true, true),
    ('cleaning_spray', 'Cleaning Spray', 'household_essential', 'cleaning', 0.83, array[]::text[], true, true),
    ('disinfecting_wipes', 'Disinfecting Wipes', 'household_essential', 'cleaning', 0.87, array[]::text[], true, true),
    ('hand_soap', 'Hand Soap', 'household_essential', 'cleaning', 0.85, array[]::text[], true, true),
    ('storage_bags', 'Storage Bags', 'household_essential', 'storage', 0.82, array[]::text[], false, true),

    -- baby_family (7)
    ('diapers', 'Diapers', 'baby_family', 'baby_care', 0.93, array[]::text[], true, true),
    ('baby_wipes', 'Baby Wipes', 'baby_family', 'baby_care', 0.92, array[]::text[], true, true),
    ('baby_formula', 'Baby Formula', 'baby_family', 'baby_feeding', 0.90, array[]::text[], true, true),
    ('kids_snacks', 'Kids Snacks', 'baby_family', 'kids_food', 0.80, array[]::text[], true, true),
    ('lunchbox_drinks', 'Lunchbox Drinks', 'baby_family', 'kids_food', 0.75, array['back_to_school']::text[], false, true),
    ('baby_food', 'Baby Food', 'baby_family', 'baby_feeding', 0.84, array[]::text[], true, true),
    ('pull_ups', 'Pull-Ups', 'baby_family', 'baby_care', 0.85, array[]::text[], true, true),

    -- personal_care (10)
    ('toothpaste', 'Toothpaste', 'personal_care', 'oral_care', 0.88, array[]::text[], true, true),
    ('toothbrushes', 'Toothbrushes', 'personal_care', 'oral_care', 0.82, array[]::text[], false, true),
    ('deodorant', 'Deodorant', 'personal_care', 'hygiene', 0.83, array[]::text[], false, true),
    ('shampoo', 'Shampoo', 'personal_care', 'hair_care', 0.82, array[]::text[], false, true),
    ('conditioner', 'Conditioner', 'personal_care', 'hair_care', 0.80, array[]::text[], false, true),
    ('body_wash', 'Body Wash', 'personal_care', 'hygiene', 0.80, array[]::text[], false, true),
    ('soap', 'Soap', 'personal_care', 'hygiene', 0.81, array[]::text[], false, true),
    ('razors', 'Razors', 'personal_care', 'grooming', 0.76, array[]::text[], false, true),
    ('lotion', 'Lotion', 'personal_care', 'skin_care', 0.74, array[]::text[], false, true),
    ('feminine_care', 'Feminine Care', 'personal_care', 'hygiene', 0.85, array[]::text[], false, true),

    -- pharmacy_wellness (8)
    ('pain_reliever', 'Pain Reliever', 'pharmacy_wellness', 'otc', 0.84, array[]::text[], true, true),
    ('allergy_medicine', 'Allergy Medicine', 'pharmacy_wellness', 'otc', 0.82, array['spring']::text[], true, true),
    ('cold_medicine', 'Cold Medicine', 'pharmacy_wellness', 'otc', 0.80, array['winter']::text[], true, true),
    ('vitamins', 'Vitamins', 'pharmacy_wellness', 'supplements', 0.76, array[]::text[], false, true),
    ('protein_shakes', 'Protein Shakes', 'pharmacy_wellness', 'supplements', 0.70, array[]::text[], false, true),
    ('first_aid_kit', 'First Aid Kit', 'pharmacy_wellness', 'first_aid', 0.73, array[]::text[], true, true),
    ('bandages', 'Bandages', 'pharmacy_wellness', 'first_aid', 0.78, array[]::text[], true, true),
    ('antacid', 'Antacid', 'pharmacy_wellness', 'otc', 0.72, array[]::text[], false, true),

    -- pet_supply (5)
    ('dog_food', 'Dog Food', 'pet_supply', 'pet_food', 0.82, array[]::text[], false, true),
    ('cat_food', 'Cat Food', 'pet_supply', 'pet_food', 0.80, array[]::text[], false, true),
    ('cat_litter', 'Cat Litter', 'pet_supply', 'pet_care', 0.77, array[]::text[], false, true),
    ('dog_treats', 'Dog Treats', 'pet_supply', 'pet_food', 0.70, array[]::text[], false, true),
    ('flea_treatment', 'Flea Treatment', 'pet_supply', 'pet_care', 0.68, array['summer']::text[], false, true),

    -- clothing_shoes (7)
    ('running_shoes', 'Running Shoes', 'clothing_shoes', 'footwear', 0.70, array[]::text[], false, true),
    ('kids_shoes', 'Kids Shoes', 'clothing_shoes', 'footwear', 0.72, array['back_to_school']::text[], false, true),
    ('school_uniforms', 'School Uniforms', 'clothing_shoes', 'school_wear', 0.69, array['back_to_school']::text[], false, true),
    ('jeans', 'Jeans', 'clothing_shoes', 'apparel', 0.63, array[]::text[], false, true),
    ('socks', 'Socks', 'clothing_shoes', 'apparel', 0.66, array[]::text[], false, true),
    ('underwear', 'Underwear', 'clothing_shoes', 'apparel', 0.67, array[]::text[], false, true),
    ('backpacks', 'Backpacks', 'clothing_shoes', 'accessories', 0.72, array['back_to_school']::text[], false, true),

    -- electronics (9)
    ('tvs', 'TVs', 'electronics', 'home_entertainment', 0.72, array['black_friday', 'holiday']::text[], false, true),
    ('laptops', 'Laptops', 'electronics', 'computing', 0.68, array['back_to_school', 'black_friday']::text[], false, true),
    ('tablets', 'Tablets', 'electronics', 'computing', 0.64, array['back_to_school', 'holiday']::text[], false, true),
    ('headphones', 'Headphones', 'electronics', 'audio', 0.66, array['holiday']::text[], false, true),
    ('phone_chargers', 'Phone Chargers', 'electronics', 'accessories', 0.62, array[]::text[], false, true),
    ('power_banks', 'Power Banks', 'electronics', 'accessories', 0.60, array[]::text[], false, true),
    ('bluetooth_speakers', 'Bluetooth Speakers', 'electronics', 'audio', 0.60, array['holiday']::text[], false, true),
    ('gaming_controllers', 'Gaming Controllers', 'electronics', 'gaming', 0.58, array['holiday']::text[], false, true),
    ('smart_watches', 'Smart Watches', 'electronics', 'wearables', 0.59, array['holiday']::text[], false, true),

    -- home_kitchen (9)
    ('air_fryers', 'Air Fryers', 'home_kitchen', 'small_appliances', 0.72, array['holiday']::text[], false, true),
    ('coffee_makers', 'Coffee Makers', 'home_kitchen', 'small_appliances', 0.70, array['holiday']::text[], false, true),
    ('microwaves', 'Microwaves', 'home_kitchen', 'appliances', 0.67, array[]::text[], false, true),
    ('cookware_sets', 'Cookware Sets', 'home_kitchen', 'cookware', 0.66, array['holiday']::text[], false, true),
    ('storage_bins', 'Storage Bins', 'home_kitchen', 'organization', 0.64, array[]::text[], false, true),
    ('bedding', 'Bedding', 'home_kitchen', 'home_textiles', 0.63, array[]::text[], false, true),
    ('towels', 'Towels', 'home_kitchen', 'home_textiles', 0.65, array[]::text[], false, true),
    ('pillows', 'Pillows', 'home_kitchen', 'home_textiles', 0.60, array[]::text[], false, true),
    ('fans', 'Fans', 'home_kitchen', 'seasonal_home', 0.61, array['summer']::text[], false, true),

    -- tools_home_improvement (9)
    ('drills', 'Drills', 'tools_home_improvement', 'power_tools', 0.68, array['holiday']::text[], false, true),
    ('tool_sets', 'Tool Sets', 'tools_home_improvement', 'hand_tools', 0.66, array['holiday']::text[], false, true),
    ('batteries', 'Batteries', 'tools_home_improvement', 'electrical', 0.74, array['storm_prep']::text[], false, true),
    ('light_bulbs', 'Light Bulbs', 'tools_home_improvement', 'electrical', 0.71, array[]::text[], false, true),
    ('paint', 'Paint', 'tools_home_improvement', 'paint_supplies', 0.60, array['spring']::text[], false, true),
    ('garden_soil', 'Garden Soil', 'tools_home_improvement', 'garden', 0.58, array['spring']::text[], false, true),
    ('fertilizer', 'Fertilizer', 'tools_home_improvement', 'garden', 0.57, array['spring']::text[], false, true),
    ('lawn_tools', 'Lawn Tools', 'tools_home_improvement', 'garden', 0.59, array['spring', 'summer']::text[], false, true),
    ('extension_cords', 'Extension Cords', 'tools_home_improvement', 'electrical', 0.62, array[]::text[], false, true),

    -- auto_travel (7)
    ('motor_oil', 'Motor Oil', 'auto_travel', 'auto_maintenance', 0.76, array[]::text[], false, true),
    ('windshield_wipers', 'Windshield Wipers', 'auto_travel', 'auto_maintenance', 0.68, array['rainy_season']::text[], false, true),
    ('car_wash_supplies', 'Car Wash Supplies', 'auto_travel', 'auto_care', 0.58, array['summer']::text[], false, true),
    ('tires', 'Tires', 'auto_travel', 'auto_maintenance', 0.65, array[]::text[], false, true),
    ('car_batteries', 'Car Batteries', 'auto_travel', 'auto_maintenance', 0.62, array['winter']::text[], false, true),
    ('luggage', 'Luggage', 'auto_travel', 'travel_gear', 0.60, array['holiday', 'summer_travel']::text[], false, true),
    ('coolers', 'Coolers', 'auto_travel', 'travel_gear', 0.58, array['summer']::text[], false, true),

    -- seasonal (8)
    ('school_supplies', 'School Supplies', 'seasonal', 'back_to_school', 0.80, array['back_to_school']::text[], false, true),
    ('halloween_candy', 'Halloween Candy', 'seasonal', 'holiday', 0.65, array['halloween']::text[], false, true),
    ('thanksgiving_turkey', 'Thanksgiving Turkey', 'seasonal', 'holiday', 0.78, array['thanksgiving']::text[], true, true),
    ('christmas_toys', 'Christmas Toys', 'seasonal', 'holiday', 0.70, array['christmas']::text[], false, true),
    ('grills', 'Grills', 'seasonal', 'outdoor', 0.64, array['summer']::text[], false, true),
    ('patio_furniture', 'Patio Furniture', 'seasonal', 'outdoor', 0.60, array['spring', 'summer']::text[], false, true),
    ('heaters', 'Heaters', 'seasonal', 'winter_home', 0.63, array['winter']::text[], false, true),
    ('beach_chairs', 'Beach Chairs', 'seasonal', 'outdoor', 0.55, array['summer']::text[], false, true)
),
prepared as (
  select
    s.intent_key,
    s.display_name,
    s.category,
    s.subcategory,
    array(
      select distinct alias_value
      from unnest(array[
        lower(s.display_name),
        replace(s.intent_key, '_', ' ')
      ]) as alias_value
      where alias_value is not null and alias_value <> ''
    ) as aliases,
    case s.intent_key
      when 'eggs' then array[
        'egg deals near me',
        'eggs sale',
        'dozen eggs weekly ad',
        'egg prices near me',
        'commissary egg deals'
      ]
      when 'laundry_detergent' then array[
        'laundry detergent deals near me',
        'detergent sale',
        'Tide deals',
        'Gain detergent sale',
        'detergent weekly ad'
      ]
      when 'tvs' then array[
        'TV deals near me',
        'television sale',
        'smart TV deals',
        'electronics weekly ad'
      ]
      when 'drills' then array[
        'drill deals near me',
        'power drill sale',
        'cordless drill deals',
        'tool sale near me'
      ]
      when 'diapers' then array[
        'diaper deals near me',
        'diapers sale',
        'baby diaper coupons',
        'weekly ad diapers'
      ]
      else array[
        format('%s deals near me', replace(s.intent_key, '_', ' ')),
        format('%s sale', replace(s.intent_key, '_', ' ')),
        format('%s weekly ad', replace(s.intent_key, '_', ' ')),
        format('%s prices near me', replace(s.intent_key, '_', ' '))
      ]
    end as search_terms,
    case
      when s.category = 'electronics' then array['parts only', 'repair service']
      when s.category = 'tools_home_improvement' then array['tool rental', 'repair service']
      else array[]::text[]
    end as negative_terms,
    case
      when s.category in ('grocery_staple', 'meat_protein', 'produce') then array['commissary', 'grocery', 'warehouse_club', 'supercenter']
      when s.category = 'household_essential' then array['grocery', 'supercenter', 'drugstore', 'warehouse_club', 'retail']
      when s.category in ('baby_family', 'personal_care', 'pharmacy_wellness') then array['drugstore', 'supercenter', 'grocery', 'warehouse_club']
      when s.category = 'pet_supply' then array['pet_store', 'supercenter', 'warehouse_club', 'retail']
      when s.category = 'clothing_shoes' then array['apparel', 'supercenter', 'retail', 'warehouse_club']
      when s.category = 'electronics' then array['electronics', 'retail', 'warehouse_club', 'supercenter']
      when s.category = 'home_kitchen' then array['home_goods', 'retail', 'warehouse_club', 'supercenter']
      when s.category = 'tools_home_improvement' then array['home_improvement', 'warehouse_club', 'retail']
      when s.category = 'auto_travel' then array['auto_parts', 'warehouse_club', 'supercenter', 'retail']
      when s.category = 'seasonal' then array['seasonal', 'supercenter', 'warehouse_club', 'retail']
      else array['retail']
    end as likely_store_types,
    case
      when s.category in ('grocery_staple', 'meat_protein', 'produce') then array['Commissary', 'Safeway', 'Costco', 'Walmart', 'Target']
      when s.category = 'household_essential' then array['Target', 'Walmart', 'Costco', 'CVS', 'Walgreens', 'Commissary']
      when s.category in ('baby_family', 'personal_care', 'pharmacy_wellness') then array['CVS', 'Walgreens', 'Target', 'Walmart', 'Costco', 'Commissary']
      when s.category = 'pet_supply' then array['Petco', 'PetSmart', 'Target', 'Walmart', 'Costco']
      when s.category = 'clothing_shoes' then array['Target', 'Walmart', 'Costco', 'Old Navy', 'Kohl''s']
      when s.category = 'electronics' then array['Target', 'Walmart', 'Costco', 'Best Buy']
      when s.category = 'home_kitchen' then array['Target', 'Walmart', 'Costco', 'Home Depot']
      when s.category = 'tools_home_improvement' then array['Home Depot', 'Lowe''s', 'Costco', 'Walmart']
      when s.category = 'auto_travel' then array['AutoZone', 'O''Reilly', 'Walmart', 'Costco', 'Target']
      when s.category = 'seasonal' then array['Target', 'Walmart', 'Costco', 'Commissary']
      else array['Target', 'Walmart']
    end as likely_store_chains,
    s.priority_score,
    s.seasonal_tags,
    s.military_relevant,
    s.household_relevant,
    true as is_active,
    true as is_seeded,
    jsonb_build_object(
      'seed_batch', 'initial_deal_intents_v1',
      'curated_by', 'system',
      'purpose', 'ShelfProof item-intent Deal Brain starter catalog'
    ) as metadata
  from seed_data s
)
insert into public.deal_intent_catalog (
  intent_key,
  display_name,
  category,
  subcategory,
  aliases,
  search_terms,
  negative_terms,
  likely_store_types,
  likely_store_chains,
  priority_score,
  seasonal_tags,
  military_relevant,
  household_relevant,
  is_active,
  is_seeded,
  metadata
)
select
  p.intent_key,
  p.display_name,
  p.category,
  p.subcategory,
  p.aliases,
  p.search_terms,
  p.negative_terms,
  p.likely_store_types,
  p.likely_store_chains,
  p.priority_score,
  p.seasonal_tags,
  p.military_relevant,
  p.household_relevant,
  p.is_active,
  p.is_seeded,
  p.metadata
from prepared p
on conflict (intent_key)
do update
set
  display_name = excluded.display_name,
  category = excluded.category,
  subcategory = excluded.subcategory,
  aliases = excluded.aliases,
  search_terms = excluded.search_terms,
  negative_terms = excluded.negative_terms,
  likely_store_types = excluded.likely_store_types,
  likely_store_chains = excluded.likely_store_chains,
  priority_score = excluded.priority_score,
  seasonal_tags = excluded.seasonal_tags,
  military_relevant = excluded.military_relevant,
  household_relevant = excluded.household_relevant,
  is_active = excluded.is_active,
  is_seeded = excluded.is_seeded,
  metadata = excluded.metadata,
  updated_at = timezone('utc', now());