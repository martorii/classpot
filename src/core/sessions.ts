import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, rows, success, type Result } from "./result";

// Capacity and booking rules run inside the database, where a lock on the class
// keeps them right when people book at the same moment. See supabase/migrations.

type Db = SupabaseClient<Database>;

/** One class on one date, as the signed-in person sees it. */
export interface ClassSession {
  id: string;
  classType: string;
  instructorId: string | null;
  instructor: string | null;
  startsAt: string;
  durationMinutes: number;
  capacity: number;
  booked: number;
  myBookingId: string | null;
  /** False if they booked with an unlimited plan, or as staff. */
  myBookingUsedCredit: boolean;
  /** Cancelling later than this loses the credit. */
  cancelBy: string;
  cancelled: boolean;
  /** Comes from a weekly class, and hasn't been separated from it. */
  weekly: boolean;
  /** They will be alerted if a spot opens. */
  onWaitlist: boolean;
}

/** What an admin chooses for a class, whether weekly or one-off. */
export interface ClassDetails {
  /** Created if the gym doesn't have it yet. */
  classType: string;
  instructorId: string | null;
  durationMinutes: number;
  capacity: number;
}

/** "startsAt" is the time on the gym's own clock, such as 2027-01-31T18:00. */
export type SessionDetails = ClassDetails & { startsAt: string };

/**
 * Classes still to come between two days on the gym's calendar, both included, soonest first.
 * Empty for anyone who isn't in the gym.
 */
export async function listSessions(db: Db, gymId: string, from: string, to: string): Promise<ClassSession[]> {
  return rows(await db.rpc("list_sessions", { gym_id: gymId, from_date: from, to_date: to })).map((session) => ({
    id: session.id,
    classType: session.class_type,
    instructorId: session.instructor_id,
    instructor: session.instructor,
    startsAt: session.starts_at,
    durationMinutes: session.duration_minutes,
    capacity: session.capacity,
    booked: session.booked,
    myBookingId: session.my_booking_id,
    myBookingUsedCredit: session.my_booking_used_credit,
    cancelBy: session.cancel_by,
    cancelled: session.cancelled,
    weekly: session.weekly,
    onWaitlist: session.on_waitlist,
  }));
}

/** Who has booked each of these classes, by class ID. Only the gym's admins see everyone. */
export async function listBookedPeople(db: Db, sessionIds: string[]): Promise<Map<string, string[]>> {
  const bookings = rows(
    await db
      .from("bookings")
      .select("session_id, person:gym_profiles!inner(name)")
      .in("session_id", sessionIds)
      .eq("status", "confirmed")
      .order("created_at"),
  );
  const people = new Map<string, string[]>();
  for (const { session_id, person } of bookings) {
    people.set(session_id, [...(people.get(session_id) ?? []), person.name]);
  }
  return people;
}

const sessionParameters = (details: SessionDetails) => ({
  class_type: details.classType,
  instructor_id: details.instructorId as string, // the generated types don't know it can be null
  starts_at: details.startsAt,
  duration_minutes: details.durationMinutes,
  capacity: details.capacity,
});

/** Adds a one-off class. Returns its ID. */
export async function createSession(db: Db, gymId: string, details: SessionDetails): Promise<Result<string>> {
  const { data, error } = await db.rpc("create_session", { gym_id: gymId, ...sessionParameters(details) });
  return error ? failure(error) : success(data);
}

/** Changes one date only, even if it belongs to a weekly class. */
export async function updateSession(db: Db, sessionId: string, details: SessionDetails): Promise<Result<null>> {
  const { error } = await db.rpc("update_session", { session_id: sessionId, ...sessionParameters(details) });
  return error ? failure(error) : success(null);
}

/** Fails with "has_bookings" if people have booked, unless "confirmed". Then their bookings are cancelled too. */
export async function cancelSession(db: Db, sessionId: string, confirmed: boolean): Promise<Result<null>> {
  const { error } = await db.rpc("cancel_session", { session_id: sessionId, confirmed });
  return error ? failure(error) : success(null);
}

/** Returns the booking's ID. */
export async function bookSession(db: Db, sessionId: string): Promise<Result<string>> {
  const { data, error } = await db.rpc("book_session", { session_id: sessionId });
  return error ? failure(error) : success(data);
}

/**
 * After the gym's deadline this loses the credit, so it fails with "late_cancellation" unless
 * "acceptLate". Before the deadline the credit always comes back.
 */
export async function cancelBooking(db: Db, bookingId: string, acceptLate: boolean): Promise<Result<null>> {
  const { error } = await db.rpc("cancel_booking", { booking_id: bookingId, accept_late: acceptLate });
  return error ? failure(error) : success(null);
}

/** For a full class. Alerts the person when a spot opens, without holding it for them. */
export async function joinWaitlist(db: Db, sessionId: string): Promise<Result<null>> {
  const { error } = await db.rpc("join_waitlist", { session_id: sessionId });
  return error ? failure(error) : success(null);
}

export async function leaveWaitlist(db: Db, sessionId: string): Promise<Result<null>> {
  const { error } = await db.rpc("leave_waitlist", { session_id: sessionId });
  return error ? failure(error) : success(null);
}
