import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, rows, success, type Result } from "./result";

// Capacity and booking rules run inside the database, where a lock on the class
// keeps them right when people book at the same moment. See supabase/migrations.

type Db = SupabaseClient<Database>;

/** One class on one date, as the signed-in person sees it. */
export interface ClassSession {
  id: string;
  title: string;
  startsAt: string;
  durationMinutes: number;
  capacity: number;
  booked: number;
  myBookingId: string | null;
}

/** Upcoming classes, soonest first. Empty for anyone who isn't in the gym. */
export async function listSessions(db: Db, gymId: string): Promise<ClassSession[]> {
  return rows(await db.rpc("list_sessions", { gym_id: gymId })).map((session) => ({
    id: session.id,
    title: session.title,
    startsAt: session.starts_at,
    durationMinutes: session.duration_minutes,
    capacity: session.capacity,
    booked: session.booked,
    myBookingId: session.my_booking_id,
  }));
}

/** Who has booked each class, by class ID. Only the gym's admins see everyone. */
export async function listBookedPeople(db: Db, gymId: string): Promise<Map<string, string[]>> {
  const bookings = rows(
    await db
      .from("bookings")
      .select("session_id, person:gym_profiles!inner(name), session:class_sessions!inner(starts_at)")
      .eq("gym_id", gymId)
      .eq("status", "confirmed")
      .gt("session.starts_at", new Date().toISOString())
      .order("created_at"),
  );
  const people = new Map<string, string[]>();
  for (const { session_id, person } of bookings) {
    people.set(session_id, [...(people.get(session_id) ?? []), person.name]);
  }
  return people;
}

/** "startsAt" is the time on the gym's own clock, such as 2027-01-31T18:00. Returns the new ID. */
export async function createSession(
  db: Db,
  session: { gymId: string; title: string; startsAt: string; durationMinutes: number; capacity: number },
): Promise<Result<string>> {
  const { data, error } = await db.rpc("create_session", {
    gym_id: session.gymId,
    title: session.title,
    starts_at: session.startsAt,
    duration_minutes: session.durationMinutes,
    capacity: session.capacity,
  });
  return error ? failure(error) : success(data);
}

export async function setSessionCapacity(db: Db, sessionId: string, capacity: number): Promise<Result<null>> {
  const { error } = await db.rpc("set_session_capacity", { session_id: sessionId, capacity });
  return error ? failure(error) : success(null);
}

/** Returns the booking's ID. */
export async function bookSession(db: Db, sessionId: string): Promise<Result<string>> {
  const { data, error } = await db.rpc("book_session", { session_id: sessionId });
  return error ? failure(error) : success(data);
}

export async function cancelBooking(db: Db, bookingId: string): Promise<Result<null>> {
  const { error } = await db.rpc("cancel_booking", { booking_id: bookingId });
  return error ? failure(error) : success(null);
}
