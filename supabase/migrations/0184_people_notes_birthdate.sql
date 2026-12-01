-- Updates 1.6.16: notes and a birthday on each person in People, so a church's
-- own member spreadsheet can be imported without losing either.
--
-- Additive and nullable; existing people stay blank. Writes go through the
-- church-scoped People server actions like every other directory field.
alter table public.members
  add column if not exists notes text,
  add column if not exists birthdate date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'members_notes_length_check'
       and conrelid = 'public.members'::regclass
  ) then
    alter table public.members
      add constraint members_notes_length_check
      check (notes is null or char_length(notes) <= 4000);
  end if;
end $$;

-- The birthday read grant is 0186, pinned in the migration baseline review.
-- Notes are deliberately never granted to authenticated: like medical_notes,
-- they can hold pastoral detail. People reads them on the server after its
-- feature check.
