import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, rows, success, type Result } from "./result";

// Who sees which class, and until when attendance can be marked, is decided by the
// database: see supabase/migrations.

type Db = SupabaseClient<Database>;
export type Attendance = Database["public"]["Enums"]["attendance"];

export interface Attendee {
  bookingId: string;
  name: string;
  /** Null until someone marks it. */
  attendance: Attendance | null;
}

/** A class that the person takes attendance for, and who is booked into it. */
export interface AttendanceClass {
  id: string;
  classType: string;
  instructor: string | null;
  startsAt: string;
  durationMinutes: number;
  capacity: number;
  cancelled: boolean;
  started: boolean;
  /** Whether the person can mark attendance now. */
  editable: boolean;
  people: Attendee[];
}

/**
 * Classes between two days on the gym's calendar, both included, past ones too. Admins get all
 * of them, instructors their own, and everyone else none.
 */
export async function listAttendance(db: Db, gymId: string, from: string, to: string): Promise<AttendanceClass[]> {
  return rows(await db.rpc("list_attendance", { gym_id: gymId, from_date: from, to_date: to })).map((session) => ({
    id: session.id,
    classType: session.class_type,
    instructor: session.instructor,
    startsAt: session.starts_at,
    durationMinutes: session.duration_minutes,
    capacity: session.capacity,
    cancelled: session.cancelled,
    started: session.started,
    editable: session.editable,
    people: session.people as unknown as Attendee[],
  }));
}

/** Marks whether someone came, or clears the mark with null. It never changes their credits. */
export async function setAttendance(db: Db, bookingId: string, attendance: Attendance | null): Promise<Result<null>> {
  const { error } = await db.rpc("set_attendance", {
    booking_id: bookingId,
    attendance: attendance as Attendance, // the generated types don't know it can be null
  });
  return error ? failure(error) : success(null);
}
