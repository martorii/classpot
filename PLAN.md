# Implementation plan

What we are building is defined in `CONTRACT.md`. This file says in what order.

## Workflow rules

1. Before starting a step, explain it to the user: what, why, how, and what the tests will check.
2. Work on that step's own branch.
3. Push to `main` only after the step's tests pass.
4. Do not begin the next step until the user has explicitly approved moving on.

Every step also keeps all earlier tests passing. New screens, emails and alerts ship in Spanish and English.

**Done when**, for every step: its gated tests pass, the branch is merged to `main`, and the user has approved moving on. Extra conditions are listed in the step.

## Overview

| Stage | Steps | Result |
|---|---|---|
| Find out | 00 (skipped) | Facts and legal answers that could change the plan |
| Booking | 01 to 10 | The gym can test booking, with plans assigned by hand |
| **Checkpoint A** | | The gym tries booking with test data or a few friendly members |
| Payments | 11 to 15 | Packs, drop-ins and memberships paid online |
| **Checkpoint B** | | The gym tries the whole product, including payments in test mode |
| Switch | 16 to 18 | Everyone moves once |

Target dates: Checkpoint A `____`, Checkpoint B `____`, switch `____`

---

## Find out

### Step 00: Gym facts and legal checks (skipped)
**Status:** skipped on 31 December 2026 by the owner's decision. The checks below are unanswered and don't block later steps, except the tax adviser's answer, which must still come before step 11.

**What and why:** Answer the "Ask the gym" and "Ask a professional" questions in `CONTRACT.md`. No code. It comes first because a wrong answer on invoices, price or products changes what we build.

**Branch:** `step-00-discovery`

**Gated checks**
- [ ] Every "Ask the gym" question has a written answer in `CONTRACT.md`
- [ ] The gym's real timetable and price list are saved as sample data, with no personal data
- [ ] A sample export from their current software has been reviewed
- [ ] The monthly price is agreed in writing
- [ ] A tax adviser has answered the Verifactu question. This must be closed before step 11, but doesn't block steps 01 to 10.

**Done when:** the first four checks are complete and the contract is updated.

---

## Booking

### Step 01: Project skeleton, live on the web
**What and why:** A nearly empty app, deployed, with a database, two languages and automatic checks. Everything later depends on being able to ship safely.

**Branch:** `step-01-skeleton`

**Gated tests**
- [x] Type checks, linting and unit tests run automatically on every push, and a failure blocks merging
- [x] A browser test opens the home page in Spanish and in English
- [x] A test fails if a text exists in one language but not the other
- [x] A health-check page confirms the database is reachable
- [x] Database and server functions are confirmed to be in an EU region

### Step 02: Logins, gyms and roles
**What and why:** People sign in, belong to one or more gyms, and have a role in each. Separating gym data is built now because adding it later is risky. The owner gets a simple way to create a gym and invite its admin.

**Branch:** `step-02-gyms-and-roles`

**Gated tests**
- [x] For every table holding gym data, a user of gym A cannot read, add, change or delete gym B's rows, tested directly against the database
- [x] A test fails if a new table with gym data has no access rules
- [x] One person with profiles in two gyms can switch between them and sees only the selected gym's data
- [x] A member cannot open admin pages or call admin actions
- [x] An invite works once and expires

### Step 03: Book one class, end to end
**What and why:** The thinnest useful slice. An admin adds a one-off session, a member books it, and both see the result. It proves the hardest rule, capacity, early on.

**Branch:** `step-03-first-booking`

**Gated tests**
- [x] 50 simultaneous requests for 10 spots produce exactly 10 bookings
- [x] A member cannot book the same session twice
- [x] Past sessions cannot be booked
- [x] Lowering capacity below the current number of bookings is refused with a clear message
- [x] Browser test: admin creates a session, member books it, member cancels, and the spot is free again

### Step 04: Weekly timetable
**What and why:** Repeating classes, with changes to single dates. This makes the app usable for a real gym.

**Branch:** `step-04-timetable`

**Gated tests**
- [x] A Monday and Wednesday 18:00 class creates the right sessions
- [x] It stays at 18:00 local time across both clock changes, in mainland Spain and in the Canary Islands
- [x] Creating sessions twice makes no duplicates
- [x] Changing one date affects only that date
- [x] Changing the repeating class updates future dates, but not dates edited by hand
- [x] Stopping a class that has future bookings warns the admin first

### Step 05: Plans and credits, assigned by hand
**What and why:** Booking now checks what a member is entitled to. Admins assign plans manually, so all the rules can be tested before any real money is involved.

**Branch:** `step-05-plans-and-credits`

**Gated tests**
- [x] Unlimited, X per period and pack plans each allow and refuse the right bookings
- [x] Plans limited to certain class types are respected
- [x] The allowance resets each period with no rollover
- [x] Expired packs cannot be used
- [x] Two simultaneous bookings with one credit left: only one succeeds
- [x] After hundreds of random actions, each balance equals its ledger and is never negative

### Step 06: Cancellation rules
**What and why:** The gym's deadline, returned or lost credits, and classes cancelled by the gym. It needs the credits from step 05.

**Branch:** `step-06-cancellations`

**Gated tests**
- [x] One minute before the deadline returns the credit, and one minute after does not
- [x] The member sees which applies before confirming
- [x] When the gym cancels a class, every booked member gets their credit back, even after the deadline
- [x] Cancelling twice returns only one credit
- [x] Moving a class to a new time recalculates the deadline

### Step 07: Alerts and background jobs
**What and why:** Email and phone alerts, sent by a reliable queue. The waitlist can't work without them.

**Branch:** `step-07-alerts`

**Gated tests**
- [x] Booking confirmations, changes, gym cancellations and reminders are each sent once, in the member's language
- [x] A failed alert is retried without sending duplicates
- [x] Members without phone alerts receive an email instead
- [x] Expired phone subscriptions are removed

The check on real phones moved to Checkpoint A, because nobody can sign in on the live site until the web domain and email service are set up.

### Step 08: Waitlist
**What and why:** Join a full class, get alerted, claim the spot first. Anyone who can book the class can take an opened spot, on the waitlist or not.

**Branch:** `step-08-waitlist`

**Gated tests**
- [x] Joining without a valid plan or credit is refused
- [x] When a spot opens, everyone waiting is alerted
- [x] 20 simultaneous claims for one spot: one succeeds and the rest get a clear message
- [x] A losing claim uses no credit and keeps its place on the waitlist
- [x] Claiming after the free-cancellation deadline shows a warning first
- [x] The waitlist closes when the class starts
- [x] Alerts leave the system within 10 seconds of a spot opening

### Step 09: Instructor view and attendance
**What and why:** Instructors see their classes and mark who came. Small, but needed for day-to-day use.

**Branch:** `step-09-attendance`

**Gated tests**
- [x] An instructor sees only their own classes
- [x] An instructor cannot reach payment or plan data, on screen or through the API
- [x] Marking a no-show does not take a second credit
- [x] An admin can correct attendance afterwards

### Step 10: Calendar feed
**What and why:** One private link that keeps a member's bookings in their calendar.

**Branch:** `step-10-calendar`

**Gated tests**
- [x] The feed is valid and shows correct times across clock changes
- [x] Moved and cancelled classes update instead of duplicating
- [x] The link can't be guessed, and resetting it disables the old one

The check in real calendar apps moved to Checkpoint A, because nobody can sign in on the live site until the web domain and email service are set up.

### Checkpoint A: the gym tries booking
- [ ] Alerts are set up on the live site (see "Setting up alerts" in `README.md`)
- [ ] Manual check: an alert arrives on a real iPhone (added to the Home Screen) and a real Android phone
- [ ] Manual check: the calendar link works in Google Calendar, Apple Calendar and Outlook
- [ ] The gym's real timetable is loaded
- [ ] An admin, an instructor and at least five members have used it for two weeks
- [ ] Their feedback is sorted into: fix now, v1, or later
- [ ] The user decides whether to continue to payments

---

## Payments

**Do not start until the tax adviser has answered the Verifactu question.** All payment steps use Stripe's test mode until step 18. Check Stripe's current documentation at the start of each step.

### Step 11: Connect Stripe and sell class packs
**What and why:** The gym connects its account and members buy packs. Packs come first because they are a single, simple payment.

**Branch:** `step-11-packs`

**Gated tests**
- [ ] A gym can't sell until Stripe confirms its account is ready
- [ ] Payment goes to the right gym's account, tested with two gyms
- [ ] Credits arrive only after Stripe confirms, not when the browser returns
- [ ] The same Stripe event sent five times adds the credits once
- [ ] Stripe events arriving out of order still give the right result
- [ ] Events with an invalid signature are rejected
- [ ] The payment confirmation matches the wording approved by the tax adviser

### Step 12: Drop-ins
**What and why:** Pay and book in one go. The spot is held for 10 minutes while the member pays.

**Branch:** `step-12-drop-ins`

**Gated tests**
- [ ] A held spot counts towards capacity
- [ ] An unpaid hold is released after 10 minutes, and the waitlist is alerted
- [ ] A payment that arrives after the hold expired books the spot if it's still free, and otherwise refunds automatically
- [ ] Cancelling before the deadline refunds the payment, and after it does not
- [ ] A class cancelled by the gym refunds every drop-in once

### Step 13: Memberships
**What and why:** Recurring billing, the riskiest part. It comes last among the products because it builds on everything before it.

**Branch:** `step-13-memberships`

**Gated tests**
- [ ] With Stripe's simulated clock, a membership renews for 12 months with the right allowance each time
- [ ] Memberships starting on the 31st renew correctly in shorter months
- [ ] A member can't accidentally buy the same membership twice
- [ ] Documents Stripe sends to members match what the tax adviser approved

### Step 14: Failed payments, card updates and cancelling
**What and why:** What happens when billing doesn't go smoothly, and what members can do themselves.

**Branch:** `step-14-billing-care`

**Gated tests**
- [ ] A failed renewal blocks new bookings, keeps existing ones, and alerts the member
- [ ] Paying the overdue amount restores booking
- [ ] Cancelling keeps access until the period ends, then stops billing
- [ ] An updated card is used for the next payment
- [ ] Payments that need the bank's extra approval can be completed

### Step 15: Admin payment tools
**What and why:** Admins need refunds, pauses, plan changes and an export for their accountant.

**Branch:** `step-15-admin-payments`

**Gated tests**
- [ ] Refunding a pack removes its unused credits, and the balance never goes negative
- [ ] A paused membership isn't billed and can't be used to book
- [ ] A plan change takes effect on the date shown to the admin
- [ ] Export totals match Stripe for a sample month
- [ ] Every admin payment action records who did it and when

### Checkpoint B: the gym tries everything
- [ ] The gym's real products are set up in test mode
- [ ] An admin completes a purchase, refund, pause and cancellation without help
- [ ] The gym confirms in writing that nothing is missing for the switch
- [ ] The user decides whether to continue to launch

---

## Switch

### Step 16: Privacy, security and backups
**What and why:** The work that must be finished before real member data arrives.

**Branch:** `step-16-privacy-security`

**Gated tests**
- [ ] A member can download their data and ask for deletion, while records the law requires are kept
- [ ] Sign-up confirms the person is 18 or over
- [ ] Every API action has been tested with the wrong role and the wrong gym
- [ ] Sign-in and booking have limits against abuse
- [ ] A backup has been restored into a separate environment
- [ ] Errors and failed background jobs alert the owner
- [ ] Someone other than the builder has reviewed payments and data separation
- [ ] Legal texts are approved and published in both languages

### Step 17: Import members and rehearse the switch
**What and why:** Load the export, invite members, and practise the whole move before doing it for real.

**Branch:** `step-17-import`

**Gated tests**
- [ ] A trial run reports problems without changing anything
- [ ] Running the import twice creates no duplicates
- [ ] Member counts, active plans and credit totals match the export
- [ ] Each new membership starts when the old paid period ends, so nobody pays twice
- [ ] Admins can see who hasn't entered payment details, and send a reminder
- [ ] A full rehearsal finishes, including how to go back to the old software

### Step 18: The switch
**What and why:** Turn on real payments and move all members at once.

**Branch:** `step-18-launch`

**Gated checks**
- [ ] One real pack, drop-in and membership have been bought and refunded
- [ ] The final import matches the export
- [ ] The old software has stopped billing before the new one starts
- [ ] The gym has a contact for problems and a plan for going back
- [ ] After one week: no overbooked classes, no double charges, and all payments match Stripe

**Done when:** the first week is clean and the gym has paid its first monthly fee.

---

## After launch

- Measure success at three months: the gym pays, and two more have signed up.
- Start looking for the next two gyms at Checkpoint B, not after the switch.
- v2 candidates: native apps, bank debit, WhatsApp alerts as a paid extra.
