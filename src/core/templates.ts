import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, rows, success, type Result } from "./result";
import type { ClassDetails } from "./sessions";

// A template is a class that repeats weekly until stopped. The database creates
// its dates eight weeks ahead. See supabase/migrations.

type Db = SupabaseClient<Database>;

/** Weekdays go from 1 for Monday to 7 for Sunday. "startTime" is on the gym's own clock, such as 18:00. */
export type WeeklyDetails = ClassDetails & { weekdays: number[]; startTime: string };
export type WeeklyClass = WeeklyDetails & { id: string };

/** Weekly classes that haven't been stopped. Empty for anyone but the gym's admins. */
export async function listTemplates(db: Db, gymId: string): Promise<WeeklyClass[]> {
  const templates = rows(
    await db
      .from("class_templates")
      .select("id, instructor_id, weekdays, start_time, duration_minutes, capacity, type:class_types!inner(name)")
      .eq("gym_id", gymId)
      .is("stopped_at", null)
      .order("start_time"),
  );
  return templates.map((template) => ({
    id: template.id,
    classType: template.type.name,
    instructorId: template.instructor_id,
    weekdays: [...template.weekdays].sort(),
    startTime: template.start_time.slice(0, 5),
    durationMinutes: template.duration_minutes,
    capacity: template.capacity,
  }));
}

export async function listClassTypes(db: Db, gymId: string): Promise<{ id: string; name: string }[]> {
  return rows(await db.from("class_types").select("id, name").eq("gym_id", gymId).order("name"));
}

const templateParameters = (details: WeeklyDetails) => ({
  class_type: details.classType,
  instructor_id: details.instructorId as string, // the generated types don't know it can be null
  weekdays: details.weekdays,
  start_time: details.startTime,
  duration_minutes: details.durationMinutes,
  capacity: details.capacity,
});

/** Returns the new weekly class's ID. */
export async function createTemplate(
  db: Db,
  gymId: string,
  details: WeeklyDetails & { startsOn: string },
): Promise<Result<string>> {
  const { data, error } = await db.rpc("create_template", {
    gym_id: gymId,
    starts_on: details.startsOn,
    ...templateParameters(details),
  });
  return error ? failure(error) : success(data);
}

/**
 * Changes all future dates, except those edited by hand. Fails with "has_bookings" if that would
 * cancel bookings, unless "confirmed".
 */
export async function updateTemplate(
  db: Db,
  templateId: string,
  details: WeeklyDetails,
  confirmed: boolean,
): Promise<Result<null>> {
  const { error } = await db.rpc("update_template", {
    template_id: templateId,
    confirmed,
    ...templateParameters(details),
  });
  return error ? failure(error) : success(null);
}

/** Ends all future dates. Fails with "has_bookings" if people have booked, unless "confirmed". */
export async function stopTemplate(db: Db, templateId: string, confirmed: boolean): Promise<Result<null>> {
  const { error } = await db.rpc("stop_template", { template_id: templateId, confirmed });
  return error ? failure(error) : success(null);
}
