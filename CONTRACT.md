# Project contract: Classpot, a gym class booking platform

Agreed on 31 December 2026. This is the source of truth for what we are building.
`PLAN.md` says in what order.

Anything marked **(default)** was proposed by Claude, not chosen in the interview. Treat it as changeable.

## Goal

A simple, cheap platform for independent gyms and studios in Spain to publish classes, take bookings and collect payments.

- **Why a gym would pick it:** it costs less and is simpler than large booking platforms.
- **First customer:** one gym has committed. It already uses booking software and is leaving because of price.
- **Success, three months after that gym switches:** it is paying the monthly fee, and two more gyms have signed up.

## Scope (in v1)

### Timetable
- Classes that repeat weekly until stopped, plus one-off sessions.
- Any single date can be changed or cancelled, for example a different instructor or time.
- Each class has a capacity, instructor, class type and duration.

### Booking
- Members book any session their plan or credits allow, or pay for a drop-in.
- Each gym sets a free-cancellation deadline, such as 4 hours before the class.
- Cancelling before the deadline returns the credit or drop-in payment.
- Cancelling late, or not showing up, loses it. Unlimited members face no penalty.
- If the gym cancels a class, credits always come back and drop-ins are refunded. **(default, confirmed in the recap)**

### Waitlist
- When a spot opens, everyone waiting is alerted. Nobody is added automatically.
- The waitlist only alerts. The open spot goes to whoever books it first, on the waitlist or not.
- Joining a waitlist requires a valid plan or credit. Drop-in customers cannot join.

### What members can buy
| Product | Rules |
|---|---|
| Recurring membership | Unlimited, or X classes per period. Can be limited to certain class types. Unused classes do not roll over. |
| Class pack | A fixed number of credits, with an expiry set by the gym. |
| Drop-in | Paid when booking. The spot is held for 10 minutes during payment. **(default, confirmed in the recap)** |

- Admins can also assign plans and credits by hand, which covers cash payments.
- Members can cancel a membership at period end and update their card.
- Pauses, plan changes and refunds go through an admin. The exception is a drop-in cancelled in time or by the gym, which is refunded automatically.
- If a membership payment fails, new bookings are blocked until it is fixed. Existing bookings stay. **(default, confirmed in the recap)**
- Card payments only at launch. **(default, confirmed in the recap)**

### Accounts and roles
| Role | Can do |
|---|---|
| Admin | Everything in their gym: timetable, members, plans, payments, settings. |
| Instructor | See their own classes and take attendance. Cannot see payments. |
| Member | Book, join waitlists, buy, manage their own membership. |
| Platform owner (you) | Create gyms and invite their first admin. |

- One login per person, with a separate profile in each gym. A gym only sees its own data.

### Alerts and calendar
- Phone alerts through the installable web app, with email as fallback.
- Members are told when they book, when the gym moves or cancels a class, and a day before it. Someone who books less than a day ahead gets no reminder. **(default)**
- A personal calendar feed members subscribe to once. It follows changes and cancellations.

### Languages
- Spanish and English at launch, covering screens, emails and alerts.
- Text a gym types, such as class names, is shown as written. **(default)**

### Moving the first gym
- Import members, plans and unused credits from an export of their current software.
- Members get an invite and enter their payment details again.

## Non-goals for v1

- Native iOS and Android apps (planned for v2)
- Issuing legal invoices
- Self-service sign-up for gyms
- Several locations per gym
- Business reports, beyond a plain data export
- Door access, QR check-in or other hardware
- Members under 18
- Health or injury notes
- Signed waivers or contracts
- WhatsApp and SMS alerts
- Multi-week courses booked as a whole
- Fees or strikes for no-shows
- Bank debit (SEPA) and Bizum
- Any country other than Spain

## Key flows

1. **Set up a gym:** the owner creates it and invites an admin. The admin connects Stripe, adds class types, instructors, products and the weekly timetable.
2. **Member joins:** opens the gym's page or an invite, creates a login, and buys or is given a plan.
3. **Book:** picks a session. The system checks plan, credits and capacity, then confirms.
4. **Drop-in:** picks a session, gets a 10-minute hold, pays, and is confirmed.
5. **Waitlist:** joins a full class, gets an alert when a spot opens, and claims it if still free.
6. **Cancel:** sees clearly whether the credit or payment will be returned before confirming.
7. **Class day:** the instructor opens the class list and marks attendance.

## Key decisions

| Decision | Why | Rejected |
|---|---|---|
| Software sold to many gyms | Biggest upside | One gym only, marketplace, portfolio project |
| Compete on simple and cheap | Matches the first gym's reason for switching | Best member experience, single niche, local fit |
| Full online payments in v1 | The gym needs them to replace its current software | Tracking only, no payments |
| Each gym's own Stripe account | The gym is the seller, and we never hold its money | Accounts we manage, Redsys |
| Gym invoices with its own tool | Should keep us out of Spain's invoicing-software rules | Certified invoicing service, issuing invoices ourselves |
| Late cancel or no-show loses the credit | Simple and well understood | Strikes, fees, no penalty |
| Waitlist is first to claim | Nobody is added by surprise and loses a credit | Automatic adding, timed offers, a mix |
| A spot that opens can be booked by anyone who can book the class | Simple, and a spot never goes unused while someone wants it | Keeping it for people on the waitlist |
| Waitlist needs a plan or credit | Avoids payment races for the same spot | Holding the spot, first to finish paying |
| Web now, native in v2 | One codebase first, with a backend ready for apps | Native from day one, email-only website |
| One login, separate gym profiles | Suits native apps and keeps gym data apart | Account per gym, one shared profile |
| Owner sets up each gym | Enough for about 10 gyms, and teaches us a lot | Self-service, request form |
| Flat monthly fee, invoiced by hand | Easy to sell against pricier rivals | Tiers, percentage, free pilot |
| Test early, switch once | Early feedback without the gym running two systems | Staged release to all members, one big launch |
| Strict tests on booking, money and data separation | Those bugs would lose the customer | Strict everywhere, mostly manual |
| Sign in with a one-time code sent by email | No passwords to forget or leak | Passwords, social logins |
| Anyone can join from a gym's page, as a member | No work for the gym. Admins and instructors need an invite. | Invite only |
| Invites work once, for one email address, for 7 days | A forwarded or old link is useless to others | Open links |
| A class is named by its type, and weekly classes get their dates eight weeks ahead | One name to fill in, and plans can be limited by it. Members can book well ahead | A separate title for each class, and creating dates without an end |
| Changing a weekly class leaves dates edited by hand alone, and warns before cancelling bookings | An admin's one-off change is deliberate, and nobody loses a spot by accident | Overwriting every date |
| A booking uses an unlimited plan first, then a limited one, then the pack that expires soonest | Members lose as little as possible | Asking the member each time |
| The class's date decides which week or month it counts towards, and whether a pack is still valid | Members can book ahead without using up this month's classes | Counting the day the booking is made |
| A plan's weeks and months count from its first day | Fair to someone who joins mid-month, and matches how memberships renew | Calendar weeks and months |
| Admins and instructors book without a plan, but take up a spot | Staff usually train for free | Giving each of them a plan |
| A new gym's cancellation deadline is 4 hours. The gym's admin can change it, which also affects existing bookings | One simple rule at any moment, and it follows a class that is moved | Fixing the deadline when each booking is made |
| The database queues each alert with the change that caused it, and the app sends them | Nothing is lost if sending fails, and there's no extra service to pay for | An outside queue service, sending while the person waits |
| One calendar link for each login, covering all their gyms, which they can see again and reset | Subscribe once, and add it to another device later | A link for each gym, showing the link only once |
| In the calendar, a class the gym cancels stays, marked as cancelled, and a booking the member cancels disappears | A gym's cancellation gets noticed, and a member's own leaves no clutter | Removing both, marking both |
| Plans and packs can't be edited, only archived | Nobody's plan changes without them knowing | Editing what people already have |
| Attendance can be marked from the start of the class. Instructors have 24 hours, and admins can correct it at any time **(default)** | A class list stays trustworthy, and nobody is marked before they could have come | Marking in advance, no time limit for instructors |
| Someone nobody marked stays unmarked **(default)** | A no-show costs nothing extra, so guessing adds nothing | Marking them as no-shows automatically |

## Architecture

- **App:** Next.js with TypeScript, as an installable web app.
- **Database and login:** Supabase (Postgres), in an EU region (Frankfurt, `eu-central-1`).
- **Hosting:** Vercel, with server functions in an EU region (Frankfurt).
- **Payments:** Stripe Connect. Each gym connects its own account and members pay that account directly.
- **Ready for native apps:** booking and payment rules live in a separate core module, reached through a versioned API. Screens never contain business rules.

### Main data
| Record | Purpose |
|---|---|
| Person | One login |
| Gym | Settings: time zone, cancellation deadline, Stripe account |
| Gym profile | Links a person to a gym with a role |
| Class template | The weekly repeating rule |
| Session | One class on one date, with its capacity |
| Product | Membership, pack or drop-in |
| Entitlement | What a member currently holds |
| Credit ledger | Every credit added, used, returned or expired. Entries are never edited. |
| Booking | Held, confirmed, cancelled, late-cancelled, attended or no-show |
| Waitlist entry | Who is waiting for which session |
| Payment | A record of what happened in Stripe |

### Rules that must never break
1. A session never has more held and confirmed bookings than its capacity, even with simultaneous requests.
2. A credit balance always equals the sum of its ledger and never goes below zero.
3. The same Stripe event processed twice changes nothing the second time.
4. No user can read or change another gym's data. The database enforces this, not only the app.
5. Dates use the gym's time zone, so an 18:00 class stays at 18:00 when the clocks change. The Canary Islands differ from mainland Spain.

## Constraints

- **Team:** one part-time developer working with Claude. Small steps, well-supported tools.
- **Deadline:** none fixed. Set a target date for each checkpoint in `PLAN.md` to avoid drift.
- **Cost:** running costs must stay well below the monthly fee.
- **Privacy:** GDPR applies. Store only name, email, phone, plans, bookings and payment references. Card details stay with Stripe.
- **Age:** members must be 18 or over.

## Risks and open questions

### Biggest risks
| Risk | What we do about it |
|---|---|
| The gym's current software may also issue its invoices, so leaving it leaves a gap | Not asked yet, because step 00 was skipped. A paid replacement would weaken the price argument. |
| Our payment records could count as invoices. Stripe also creates its own "invoice" for each membership renewal. | Get a Spanish tax adviser to review the exact flow before building payments. |
| Members don't re-enter their payment details | Rehearse the move, send reminders, and give the gym a list of who is missing |
| Members are charged by both systems during the switch | Start each new membership when the old paid period ends |
| iPhone users only get alerts after adding the app to their Home Screen | Guide them during sign-up, and measure how many turn alerts on |
| Building for one gym that never pays | Agree the price in writing. Step 00 was skipped, so this is still open. |

### Spain's invoicing-software rules (Verifactu)
- Status checked on 31 December 2026. The deadline for companies and the self-employed is 6 October 2028, under Royal Decree-law 43/2026.
- Congress still had to ratify that decree, and one source found no vote as of 19 December 2026. If it fails, the earlier 2027 dates return.
- Software makers have had their own deadline since 29 July 2025. How the latest delay affects them is not confirmed.
- Sources: [status in December 2026](https://mejoresclinicasdentales.com/blog/verifactu-clinicas-dentales/), [decree summary](https://menfisgrup.es/blog/verifactu-aplazado-6-octubre-2028/), [KPMG on software makers](https://assets.kpmg.com/content/dam/kpmgsites/es/pdf/2025/09/tax-alert-verifactu-calendario-adaptacion-sistemas-facturacion-23580700-4.pdf.coredownload.inline.pdf)

### Ask the gym
Step 00 was skipped on 31 December 2026 by the owner's decision, so these are still unanswered.

- What do they pay now, when does the contract end, and what would they pay us?
- Which products do they sell, at what prices, and with what rules?
- Who issues their invoices today?
- What can they export from their current software?
- How far ahead can members book, and is there a limit on active bookings?
- Do they have members under 18? If so, what happens to them?

### Ask a professional
The tax adviser's answer is still required before step 11.

- **Tax adviser:** do our payment confirmations or Stripe's renewal documents bring us under Verifactu?
- **Lawyer:** data agreements between us and each gym, privacy notice, membership terms, online cancellation, and withdrawal rights for online purchases.

### Decide before building that step
| Question | Suggested answer |
|---|---|
| Claiming a spot after the cancellation deadline | Allowed, with a clear warning that it can't be cancelled for free |
