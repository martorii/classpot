import { expect, test } from "@playwright/test";
import { connect, createSession } from "../tests/db/helpers";
import { createGymWith, getAccessToken, newEmail, openAs } from "./helpers";

test("an instructor marks their own class, and the admin corrects it", async ({ browser, request }) => {
  const [adminEmail, instructorEmail, memberEmail] = [newEmail("admin"), newEmail("iris"), newEmail("mia")];
  const admin = await openAs(browser, adminEmail);
  const instructor = await openAs(browser, instructorEmail);
  const member = await openAs(browser, memberEmail);
  const slug = await createGymWith([
    { email: adminEmail, name: "Ada", role: "admin" },
    { email: instructorEmail, name: "Iris", role: "instructor" },
    { email: memberEmail, name: "Mia", role: "member" },
  ]);
  const db = await connect();
  const { rows: gyms } = await db.query("select id from public.gyms where slug = $1", [slug]);
  // Already started: one led by Iris, and one by nobody.
  const mine = await createSession(db, gyms[0].id, { capacity: 10, startsIn: "-1 hour" });
  const other = await createSession(db, gyms[0].id, { capacity: 10, startsIn: "-1 hour" });
  await db.query("update public.class_types set name = 'Yoga' where gym_id = $1", [gyms[0].id]);
  await db.query(
    "update public.class_sessions set instructor_id = (select id from public.gym_profiles where gym_id = $1 and name = 'Iris') where id = $2",
    [gyms[0].id, mine],
  );
  await db.query(
    `insert into public.bookings (gym_id, session_id, profile_id)
     select p.gym_id, s.id, p.id from public.gym_profiles p, unnest($2::uuid[]) as s(id)
     where p.gym_id = $1 and p.name = 'Mia'`,
    [gyms[0].id, [mine, other]],
  );
  const { rows } = await db.query(
    "select (starts_at at time zone 'Atlantic/Canary')::date::text as day from public.class_sessions where id = $1",
    [mine],
  );
  await db.end();

  await instructor.goto(`/en/g/${slug}`);
  await instructor.getByRole("link", { name: "Attendance" }).click();
  await instructor.goto(`/en/g/${slug}/attendance?week=${rows[0].day}`);
  const yoga = instructor.getByRole("article", { name: "Yoga" });
  await expect(yoga).toHaveCount(1);
  const came = yoga.getByRole("button", { name: "Came" });
  const missed = yoga.getByRole("button", { name: "No-show" });
  await missed.click();
  await expect(missed).toHaveAttribute("aria-pressed", "true");
  expect((await instructor.goto(`/en/g/${slug}/admin/plans`))!.status()).toBe(404);

  await admin.goto(`/en/g/${slug}/attendance?week=${rows[0].day}`);
  await expect(admin.getByRole("article", { name: "Yoga" })).toHaveCount(2);
  const corrected = admin.getByRole("article", { name: "Yoga" }).filter({ hasText: "with Iris" });
  await expect(corrected.getByRole("button", { name: "No-show" })).toHaveAttribute("aria-pressed", "true");
  await corrected.getByRole("button", { name: "Came" }).click();
  await expect(corrected.getByRole("button", { name: "Came" })).toHaveAttribute("aria-pressed", "true");
  await expect(corrected.getByRole("button", { name: "No-show" })).toHaveAttribute("aria-pressed", "false");
  await instructor.goto(`/en/g/${slug}/attendance?week=${rows[0].day}`);
  await expect(came).toHaveAttribute("aria-pressed", "true");

  expect((await member.goto(`/en/g/${slug}/attendance`))!.status()).toBe(404);

  // The API answers the same way.
  const api = async (email: string) => ({ Authorization: `Bearer ${await getAccessToken(email)}` });
  const [asInstructor, asMember] = [await api(instructorEmail), await api(memberEmail)];
  const url = `/api/v1/gyms/${slug}/attendance?from=${rows[0].day}`;
  const listed = await (await request.get(url, { headers: asInstructor })).json();
  expect(listed.sessions.map((s: { id: string }) => s.id)).toEqual([mine]);
  expect((await request.get(url, { headers: asMember })).status()).toBe(403);
  const booking = listed.sessions[0].people[0].bookingId;
  const marked = `/api/v1/bookings/${booking}/attendance`;
  expect((await request.put(marked, { headers: asInstructor, data: { attendance: null } })).status()).toBe(200);
  expect((await request.put(marked, { headers: asInstructor, data: {} })).status()).toBe(400);
  expect((await request.put(marked, { headers: asMember, data: { attendance: "attended" } })).status()).toBe(404);
  // No plan data, not even through the API: only their own.
  const plans = await (await request.get(`/api/v1/gyms/${slug}/plans`, { headers: asInstructor })).json();
  expect(plans.plans).toHaveLength(1);
});
