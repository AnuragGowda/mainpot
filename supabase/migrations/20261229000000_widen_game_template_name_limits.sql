begin;

-- Match the 80-character template limits in lib/name-validation.ts
-- (TEMPLATE_NAME_MAX_LENGTH) while preserving printable-character checks.
alter table public.game_templates
  drop constraint if exists game_templates_name_compact_check,
  add constraint game_templates_name_compact_check
  check (
    char_length(btrim(name)) between 1 and 80
    and name !~ '[[:cntrl:]]'
  ) not valid;

alter table public.game_templates
  drop constraint if exists game_templates_game_name_compact_check,
  add constraint game_templates_game_name_compact_check
  check (
    char_length(btrim(game_name)) between 1 and 80
    and game_name !~ '[[:cntrl:]]'
  ) not valid;

commit;
