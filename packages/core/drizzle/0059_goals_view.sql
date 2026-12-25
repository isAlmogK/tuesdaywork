-- Goals boards made from the template before the Goals view (the target icon and an item Goal column) become goals
-- boards: 'goals' goes first in their views. Any other board with a Goal column keeps its table and can add the view.
UPDATE "boards" b SET "views" = array_prepend('goals', b."views")
WHERE NOT ('goals' = ANY (b."views"))
  AND b."icon" = 'target'
  AND EXISTS (SELECT 1 FROM "columns" c WHERE c."board_id" = b."id" AND c."type" = 'goal' AND c."scope" = 'item');
