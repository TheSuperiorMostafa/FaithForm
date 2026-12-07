-- People: a wedding anniversary on each person, next to the birthday from 0184.
-- The Events calendar shows it, yearly, to staff who can read birthdays.
--
-- Additive and nullable; existing people stay blank. Writes go through the
-- church-scoped People server actions like every other directory field.
alter table public.members
  add column if not exists anniversary date;

-- Same read access as the birthday (0186): 0110 replaced table-wide members
-- SELECT with named columns, so authenticated People reads that name this
-- column would otherwise fail. One directory field, read-only. Notes and
-- medical notes stay server-only.
grant select (anniversary) on table public.members to authenticated;
