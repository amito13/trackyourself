-- Custom exercises: each account can add its own exercises next to the shared
-- library. Apply in the Supabase SQL Editor as postgres BEFORE shipping the app
-- version that creates them (older clients keep working unchanged).
--
-- Note for future library migrations: the library name index is now partial, so
-- upserts must say `on conflict (lower(name), muscle_group) where not is_custom`.
begin;

alter table public.exercises drop constraint shared_library_only;
alter table public.exercises add constraint exercise_owner check (
  (is_custom and created_by is not null and image_url is null)
  or (not is_custom and created_by is null));
alter table public.exercises add constraint custom_exercise_name_length
  check (not is_custom or length(name) <= 60);

-- Library names stay globally unique; custom names are unique per account only.
drop index public.exercise_library_name;
create unique index exercise_library_name on public.exercises(lower(name), muscle_group)
  where not is_custom;
create unique index custom_exercise_name
  on public.exercises(created_by, lower(name), muscle_group)
  where is_custom and deleted_at is null;
create index custom_exercises_sync on public.exercises(created_by, updated_at, id)
  where is_custom;

-- Everyone reads the library; only the owner reads or writes their own exercises.
-- No delete privilege: removal is a tombstone (deleted_at), like every other table.
drop policy read_library on public.exercises;
create policy read_library on public.exercises for select to authenticated
  using (not is_custom or created_by = (select auth.uid()));
grant insert, update on public.exercises to authenticated;
create policy own_custom_insert on public.exercises for insert to authenticated
  with check (is_custom and created_by = (select auth.uid()));
create policy own_custom_update on public.exercises for update to authenticated
  using (is_custom and created_by = (select auth.uid()))
  with check (is_custom and created_by = (select auth.uid()));

-- Foreign keys bypass RLS, so stop plans and workouts from referencing another
-- account's custom exercise by ID.
create function tracker_private.guard_exercise_owner()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.exercises e where e.id = new.exercise_id
      and (not e.is_custom or e.created_by = new.user_id)) then
    raise exception 'Exercise is not available to this account';
  end if;
  return new;
end;
$$;
revoke all on function tracker_private.guard_exercise_owner() from public, anon, authenticated;
create trigger a_guard_exercise_owner before insert or update of exercise_id, user_id
  on public.workout_day_exercises
  for each row execute function tracker_private.guard_exercise_owner();
create trigger a_guard_exercise_owner before insert or update of exercise_id, user_id
  on public.session_exercises
  for each row execute function tracker_private.guard_exercise_owner();

commit;
