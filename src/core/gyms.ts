import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, success, type Result } from "./result";

// Who may do what is enforced by the database: see supabase/migrations.

type Db = SupabaseClient<Database>;
export type GymRole = Database["public"]["Enums"]["gym_role"];
export type InviteRole = Exclude<GymRole, "member">;

export const timeZones = ["Europe/Madrid", "Atlantic/Canary", "Africa/Ceuta"] as const;

export interface MyProfile {
  name: string;
  role: GymRole;
  gym: { id: string; slug: string; name: string };
}

/** Reads fail only on a bug or an outage, so they throw instead of returning a Result. */
function rows<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error || data === null) throw new Error(error?.message ?? "No data");
  return data;
}

export async function listMyProfiles(db: Db, userId: string): Promise<MyProfile[]> {
  return rows(
    await db
      .from("gym_profiles")
      .select("name, role, gym:gyms!inner(id, slug, name)")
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
  return error ? failure(error.message) : success(data);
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
  return error ? failure(error.message) : success(data);
}

/** Returns the slug of the gym joined. */
export async function acceptInvite(db: Db, token: string, name: string): Promise<Result<string>> {
  const { data, error } = await db.rpc("accept_invite", { token, name });
  return error ? failure(error.message) : success(data);
}

export async function joinGym(db: Db, slug: string, name: string): Promise<Result<null>> {
  const { error } = await db.rpc("join_gym", { slug, name });
  return error ? failure(error.message) : success(null);
}
