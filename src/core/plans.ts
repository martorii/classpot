import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, rows, success, type Result } from "./result";

// Which plan pays for a class, and whether any credits are left, is decided by
// the database while it books: see supabase/migrations.

type Db = SupabaseClient<Database>;
type Enums = Database["public"]["Enums"];

/** What a plan or pack allows. */
export interface PlanRules {
  name: string;
  kind: Enums["product_kind"];
  /** Classes per period, or credits in a pack. Null for unlimited plans. */
  classes: number | null;
  /** Only for limited plans. */
  period: Enums["allowance_period"] | null;
  /** The only class types it covers, by name. Empty means all. */
  classTypes: string[];
}

export type Product = PlanRules & { id: string; validDays: number | null };

/** A plan or pack that someone has. Days are on the gym's calendar, such as 2027-01-31. */
export type Entitlement = PlanRules & {
  id: string;
  startsOn: string;
  /** The last day it can be used. Null if it goes on until someone ends it. */
  endsOn: string | null;
  /** Classes left now. Null if unlimited. */
  remaining: number | null;
  /** The last day of the current week or month of a limited plan. */
  periodEndsOn: string | null;
};

export interface CreditEntry {
  id: string;
  amount: number;
  reason: Enums["credit_reason"];
  createdAt: string;
  product: string;
  /** The class it was used for, or came back from. */
  session: { classType: string; startsAt: string } | null;
  /** The booking was cancelled too late, so its credit stays used. */
  lost: boolean;
}

/** What the gym offers now, without archived products. */
export async function listProducts(db: Db, gymId: string): Promise<Product[]> {
  const products = rows(
    await db
      .from("products")
      .select("id, name, kind, classes, period, valid_days, covers:product_class_types(type:class_types!inner(name))")
      .eq("gym_id", gymId)
      .is("archived_at", null)
      .order("kind")
      .order("name"),
  );
  return products.map(({ valid_days, covers, ...product }) => ({
    ...product,
    validDays: valid_days,
    classTypes: covers.map(({ type }) => type.name).sort(),
  }));
}

export interface NewProduct {
  kind: Enums["product_kind"];
  name: string;
  classes: number | null;
  period: Enums["allowance_period"] | null;
  validDays: number | null;
  classTypeIds: string[];
}

/** Returns the new product's ID. The database checks that the details fit the kind. */
export async function createProduct(db: Db, gymId: string, product: NewProduct): Promise<Result<string>> {
  const { data, error } = await db.rpc("create_product", {
    gym_id: gymId,
    kind: product.kind,
    name: product.name,
    // The generated types don't know that these can be null.
    classes: product.classes as number,
    period: product.period as Enums["allowance_period"],
    valid_days: product.validDays as number,
    class_type_ids: product.classTypeIds,
  });
  return error ? failure(error) : success(data);
}

/** It can no longer be given to anyone. People who have it keep it. */
export async function archiveProduct(db: Db, productId: string): Promise<Result<null>> {
  const { error } = await db.rpc("archive_product", { product_id: productId });
  return error ? failure(error) : success(null);
}

/** What someone has now or will have later. Empty for anyone but that person and the gym's admins. */
export async function listEntitlements(db: Db, profileId: string): Promise<Entitlement[]> {
  return rows(await db.rpc("list_entitlements", { profile_id: profileId })).map((held) => ({
    id: held.id,
    name: held.name,
    kind: held.kind,
    classes: held.classes,
    period: held.period,
    classTypes: held.class_types,
    startsOn: held.starts_on,
    endsOn: held.ends_on,
    remaining: held.remaining,
    periodEndsOn: held.period_ends_on,
  }));
}

/**
 * Gives someone a plan or pack, and returns its ID. Without a last day, a pack lasts as long
 * as the gym set, and a plan goes on until it is ended.
 */
export async function assignProduct(
  db: Db,
  profileId: string,
  { productId, startsOn, endsOn }: { productId: string; startsOn: string; endsOn: string | null },
): Promise<Result<string>> {
  const { data, error } = await db.rpc("assign_product", {
    profile_id: profileId,
    product_id: productId,
    starts_on: startsOn,
    ends_on: endsOn as string, // the generated types don't know it can be null
  });
  return error ? failure(error) : success(data);
}

/** Nothing more can be booked with it. Classes already booked stay booked. */
export async function endEntitlement(db: Db, entitlementId: string): Promise<Result<null>> {
  const { error } = await db.rpc("end_entitlement", { entitlement_id: entitlementId });
  return error ? failure(error) : success(null);
}

/** Adds credits to a pack, or removes them if the amount is negative. */
export async function adjustCredits(db: Db, entitlementId: string, amount: number): Promise<Result<null>> {
  const { error } = await db.rpc("adjust_credits", { entitlement_id: entitlementId, amount });
  return error ? failure(error) : success(null);
}

/** Someone's latest credit changes, newest first. */
export async function listCreditHistory(db: Db, profileId: string): Promise<CreditEntry[]> {
  const entries = rows(
    await db
      .from("credit_entries")
      .select(
        `id, amount, reason, created_at,
        period:credit_periods!inner(held:entitlements!inner(profile_id, product:products!inner(name))),
        booking:bookings(cancelled_late, session:class_sessions!inner(starts_at, type:class_types!inner(name)))`,
      )
      .eq("period.held.profile_id", profileId)
      .order("created_at", { ascending: false })
      .limit(100),
  );
  return entries.map(({ id, amount, reason, created_at, period, booking }) => ({
    id,
    amount,
    reason,
    createdAt: created_at,
    product: period.held.product.name,
    lost: reason === "used" && booking?.cancelled_late === true,
    session: booking && { classType: booking.session.type.name, startsAt: booking.session.starts_at },
  }));
}
