import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, rows, success, type Result } from "./result";

// Who may do what is enforced by the database: see supabase/migrations.

type Db = SupabaseClient<Database>;
export type GymRole = Database["public"]["Enums"]["gym_role"];
export type InviteRole = Exclude<GymRole, "member">;

export const timeZones = ["Europe/Madrid", "Atlantic/Canary", "Africa/Ceuta"] as const;

export interface MyProfile {
  id: string;
  name: string;
  role: GymRole;
  gym: { id: string; slug: string; name: string; time_zone: string; cancellation_hours: number };
}

export async function listMyProfiles(db: Db, userId: string): Promise<MyProfile[]> {
  return rows(
    await db
      .from("gym_profiles")
      .select("id, name, role, gym:gyms!inner(id, slug, name, time_zone, cancellation_hours)")
      .eq("user_id", userId)
      .order("created_at"),
  );
}

export async function isPlatformOwner(db: Db, userId: string): Promise<boolean> {
  return rows(await db.from("platform_owners").select("user_id").eq("user_id", userId)).length > 0;
}

export async function listAllGyms(db: Db) {
  return rows(await db.from("gyms").select("id, slug, name").order("name"));
}

export async function listPeople(db: Db, gymId: string) {
  return rows(await db.from("gym_profiles").select("id, name, role").eq("gym_id", gymId).order("name"));
}

export async function listOpenInvites(db: Db, gymId: string) {
  return rows(
    await db
      .from("invites")
      .select("id, email, role")
      .eq("gym_id", gymId)
      .is("accepted_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at"),
  );
}

export async function getGymName(db: Db, slug: string): Promise<string | null> {
  return rows(await db.rpc("get_gym_page", { slug }))[0]?.name ?? null;
}

export async function getInvite(db: Db, token: string) {
  return rows(await db.rpc("get_invite", { token }))[0] ?? null;
}

export async function createGym(
  db: Db,
  gym: { slug: string; name: string; timeZone: string },
): Promise<Result<string>> {
  const { data, error } = await db.rpc("create_gym", { slug: gym.slug, name: gym.name, time_zone: gym.timeZone });
  return error ? failure(error) : success(data);
}

/** Returns the secret for the invite link, which can't be read again later. */
export async function createInvite(
  db: Db,
  invite: { gymId: string; email: string; role: InviteRole },
): Promise<Result<string>> {
  const { data, error } = await db.rpc("create_invite", {
    gym_id: invite.gymId,
    email: invite.email,
    role: invite.role,
  });
  return error ? failure(error) : success(data);
}

/** Returns the slug of the gym joined. */
export async function acceptInvite(db: Db, token: string, name: string): Promise<Result<string>> {
  const { data, error } = await db.rpc("accept_invite", { token, name });
  return error ? failure(error) : success(data);
}

export async function joinGym(db: Db, slug: string, name: string): Promise<Result<null>> {
  const { error } = await db.rpc("join_gym", { slug, name });
  return error ? failure(error) : success(null);
}

/** Applies at once, also to classes already booked. */
export async function setCancellationHours(db: Db, gymId: string, hours: number): Promise<Result<null>> {
  const { error } = await db.rpc("set_cancellation_hours", { gym_id: gymId, hours });
  return error ? failure(error) : success(null);
}

/** People who can lead classes. */
export async function listInstructors(db: Db, gymId: string) {
  return rows(await db.from("gym_profiles").select("id, name").eq("gym_id", gymId).neq("role", "member").order("name"));
}
