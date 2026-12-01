-- 0110 deliberately replaced table-wide members SELECT with named columns.
-- 0184 added a birthday after that allowlist, so authenticated People reads
-- that name it would otherwise fail. Grant only this one directory field, as
-- 0169 did for address and gender; notes stay server-only like medical notes.
grant select (birthdate) on table public.members to authenticated;
