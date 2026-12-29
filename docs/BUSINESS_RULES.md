# Stayra – Business Rules

## 1. Introduction

This document defines the business rules and operational logic governing the Stayra platform.

These rules determine how customers, hotel owners, and platform administrators interact with the system and define the restrictions that must be enforced by the backend.

The backend must enforce all business rules regardless of frontend validation.

---

## 2. User Roles and Permissions

Stayra supports three user roles:

### 2.1 Customer

A customer can:

- Register and log in.
- Browse approved hotels.
- Search, filter, and sort hotels.
- View hotel details and rooms.
- Check room availability.
- Create bookings.
- View personal bookings.
- Cancel their own pending bookings.
- Submit a hotel registration request.
- Update and resubmit their rejected hotel registration request.

A customer cannot:

- Access another customer's bookings.
- Cancel another customer's bookings.
- Cancel confirmed bookings.
- Manage hotel information except for updating their own rejected hotel registration request.
- Manage rooms or hotel bookings.
- Access hotel owner or administrator features.

### 2.2 Hotel Owner

A hotel owner can:

- Manage their hotel profile.
- Create, update, and manage rooms belonging to their hotel.
- View bookings associated with their rooms.
- Manage hotel bookings.
- Cancel pending bookings associated with their own hotel's rooms.
- Perform customer check-in and check-out for their hotel's bookings.
- Access their hotel's dashboard and statistics.

The Hotel Owner role is assigned only after a Platform Administrator approves the user's hotel registration request.

A hotel owner cannot:

- Register or own multiple hotels.
- Access another hotel's information or resources.
- Manage another hotel's rooms or bookings.
- Cancel bookings belonging to another hotel.
- Cancel confirmed bookings.
- Approve or reject hotel registrations.
- Access platform administration features.
- Perform check-in or check-out for bookings belonging to another hotel.
- Create bookings (booking is reserved for customers).

**Ownership Rules:**

- Each hotel must have exactly one owner.
- Each owner can have at most one hotel.
- Hotel staff accounts and staff management are not supported.
- Ownership must always be verified on the backend.

### 2.3 Platform Administrator

A platform administrator can:

- Manage platform users.
- View hotel registration requests.
- Approve or reject hotels.
- Manage hotels across the platform.
- Monitor platform activity.
- Access platform-wide statistics.
- View all platform bookings.
- Cancel any pending booking across the platform.

Platform administrators have centralized management permissions.

Platform administrators cannot:

- Perform customer check-in or check-out operations. These operations are exclusively handled by the respective Hotel Owner.
- Create bookings.
- Cancel confirmed bookings.

---

## 3. Hotel Registration and Approval

### 3.1 Hotel Registration

- Only authenticated customers can submit hotel registration requests.
- Each customer can submit a registration request for one hotel only.
- A hotel must have an associated owner.
- A hotel registration must contain all required hotel information.
- Newly registered hotels must have `pending` status.
- Submitting a hotel registration request does not automatically upgrade the customer's role.
- The customer's role remains `customer` while the registration is pending.
- Hotel registration does not automatically make the hotel publicly visible.

### 3.2 Hotel Approval

Newly registered hotels require approval from a Platform Administrator.

The hotel approval workflow supports three statuses:

- `pending`
- `approved`
- `rejected`

Rules:

- Pending hotels must not appear in customer-facing listings.
- Rejected hotels must not appear in customer-facing listings.
- Only approved hotels can appear publicly.
- Only approved hotels can receive new bookings.
- Only Platform Administrators can approve or reject hotels.
- When a hotel registration is approved, the associated user's role must be upgraded from `customer` to `hotel_owner`.
- The hotel status update to `approved` and the user's role upgrade to `hotel_owner` must happen within the same database transaction.
- If either operation fails, the entire transaction must be rolled back.
- A customer must not become a Hotel Owner before their hotel registration is approved.

### 3.3 Hotel Rejection

- The administrator must provide a rejection reason when rejecting a hotel.
- The rejection reason must be stored in `rejection_reason`.
- Rejected hotels remain unavailable to customers.
- Rejecting a hotel must not upgrade the customer's role.
- The user remains a `customer` after rejection.
- The customer can update their rejected hotel's information and resubmit it for approval.
- Resubmitted hotels must return to `pending` status.
- Resubmitted hotels must remain hidden until they receive approval.
- The customer must not be able to bypass the approval process.

### 3.4 Hotel Management

- Hotel owners can manage only their own hotel.
- Hotel owners can update their hotel information.
- Hotel ownership cannot be changed through ordinary hotel profile updates.
- Hotel owners cannot directly change the approval status.
- Changes to an approved hotel's information do not require additional administrator approval.
- Updating hotel information must not allow an unapproved hotel to become publicly visible.

---

## 4. Hotel Management Rules

### 4.1 Hotel Visibility

Customer-facing hotel listings must include approved hotels only.

This restriction applies to:

- Hotel search.
- Hotel listings.
- Hotel details.
- Hotel room discovery.
- Room availability searches.

The backend must not rely on frontend filtering to hide unapproved hotels.

### 4.2 Hotel Data Isolation

- Every hotel belongs to one owner.
- An owner can access only their own hotel.
- Hotel-related operations must verify ownership.
- The backend must derive the owner identity from the authenticated user.
- Client-provided `owner_id` must never be trusted as proof of ownership.

### 4.3 Hotel Suspension

Hotel suspension is not supported in the current project scope.

Platform administrators cannot suspend an approved hotel through a separate suspension workflow.

---

## 5. Room Management Rules

### 5.1 Room Ownership

- Every room must belong to exactly one hotel.
- A hotel owner can manage rooms belonging only to their hotel.
- Room operations must verify hotel ownership.
- Customers can view rooms belonging to approved hotels.

### 5.2 Room Creation

A room must satisfy the following conditions:

- A valid hotel must exist.
- The authenticated owner must own the hotel.
- The room number must be unique within its hotel.
- Room capacity must be greater than zero.
- Room price per night must not be negative.
- Required room information must be provided.

### 5.3 Room Updates

- Hotel owners can update their own rooms.
- Hotel owners cannot update rooms belonging to other hotels.
- Room updates must preserve database constraints.
- Room availability must be checked before confirming new bookings.
- Updating a room's price or capacity must not silently modify existing bookings.

### 5.4 Room Status

Rooms support the following statuses:

- `available`
- `maintenance`
- `unAvailable`

Rules:

- Rooms with `available` status can be considered for new bookings, subject to availability checks.
- Rooms with `maintenance` status must not receive new bookings.
- Rooms with `unAvailable` status must not receive new bookings.
- Changing a room's status must not silently modify existing bookings.
- Room status must be checked by the backend when processing new bookings.

### 5.5 Room Availability

Room availability depends on:

- Room status.
- Existing active reservations.
- Requested check-in date.
- Requested check-out date.
- Room capacity.

A room must not be considered available if it has an overlapping active reservation for the requested period.

---

## 6. Booking Rules

### 6.1 Booking Requirements

A customer can create a booking only when:

- The user is authenticated and has the `customer` role. Hotel owners and platform administrators cannot create bookings.
- The requested room exists.
- The associated hotel is approved.
- The room has `available` status.
- The requested dates are valid.
- The number of guests does not exceed room capacity.
- The room has no overlapping active reservation.

### 6.2 Booking Dates

- `check_in` represents the planned arrival date.
- `check_out` represents the planned departure date.
- Check-out must be later than check-in.
- Check-in cannot be in the past. "Today" is evaluated in the platform timezone (`DASHBOARD_TIMEZONE`), not in the server's timezone.
- Same-day check-in is allowed if the requested date is today and the room is available.
- Availability must be checked for the entire requested stay.

### 6.3 Overlapping Reservations

A room cannot have multiple conflicting active reservations.

Two reservations overlap when:

`Existing Check-in < Requested Check-out`

AND

`Existing Check-out > Requested Check-in`

This interval rule allows consecutive reservations when one booking's check-out date is equal to another booking's check-in date.

Availability checks must be enforced on the backend.

PostgreSQL uses an `EXCLUDE` constraint to prevent overlapping date ranges for the same room among bookings with `pending` or `confirmed` status.

Rules:

- A `pending` booking prevents another overlapping booking while its 15-minute hold is valid.
- A `confirmed` booking always prevents overlapping bookings until it is cancelled or otherwise handled according to applicable booking policies.
- A `cancelled` booking does not prevent overlapping bookings.
- Expired `pending` bookings must be changed to `cancelled` before a new overlapping booking is created.
- The backend must perform expiration handling before checking availability and creating a new booking.
- The expiration cleanup, availability check, and new booking creation must be performed safely using a database transaction and appropriate concurrency controls.
- The backend must lock the requested room during this critical operation to prevent simultaneous booking requests from creating conflicting reservations.
- The database constraint remains the final protection against overlapping active reservations.

### 6.4 Guest Capacity

- `guests_count` must be greater than zero.
- `guests_count` must not exceed the room's capacity.
- Invalid guest counts must be rejected by the backend.

### 6.5 Booking Price

- The booking total price must be calculated by the backend.
- The room's `price_per_night` already includes tax. The total price is the number of nights multiplied by the price per night; no additional tax is added.
- The amount charged by the payment provider must equal the stored total price.
- The backend must not trust a total price submitted by the client.
- The total price must not be negative.
- The booking must preserve its calculated total price.

### 6.6 Booking Status

Bookings support exactly three statuses:

- `pending`
- `confirmed`
- `cancelled`

Rules:

- New bookings start with `pending` status.
- A booking becomes `confirmed` after successful payment verification by the backend and validation that the booking is still eligible for confirmation.
- A booking that is cancelled must have `cancelled` status.
- Expired pending bookings are handled using the cancellation status; there is no separate `expired` booking status.
- A `pending` booking is eligible for confirmation only within its 15-minute hold period.
- A `pending` booking that has exceeded its hold period must not be changed to `confirmed`.
- `confirmed` bookings remain active reservations under the current cancellation policy.
- A `confirmed` booking cannot transition to `cancelled` until the confirmed booking cancellation and refund policies are defined and implemented.

### 6.7 Booking Access

**Customers:**

- Can view their own bookings.
- Cannot access another customer's bookings.
- Can cancel their own `pending` bookings only.
- Cannot cancel `confirmed` bookings.

**Hotel Owners:**

- Can view bookings associated with rooms belonging to their hotel.
- Can manage bookings associated with their hotel's rooms.
- Can cancel `pending` bookings associated with their own hotel's rooms only.
- Cannot cancel bookings associated with another hotel's rooms.
- Cannot cancel `confirmed` bookings.

**Platform Administrators:**

- Have centralized access to platform booking information.
- Can view all bookings across the platform.
- Can cancel any `pending` booking.
- Cannot cancel `confirmed` bookings.
- Cannot perform check-in or check-out operations.

### 6.8 Booking Cancellation

Current rules:

- A customer can cancel their own `pending` booking only.
- A Hotel Owner can cancel `pending` bookings associated with rooms belonging to their own hotel only.
- A Platform Administrator can cancel any `pending` booking across the platform.
- No role can cancel a `confirmed` booking under the current cancellation policy.
- A booking that already has `cancelled` status cannot be cancelled again.
- Cancellation uses the `cancelled` status.
- The status update must apply only while the booking is still `pending`, so it cannot conflict with a payment confirmation processed at the same moment.
- Hotel ownership must be verified on the backend through the booking's room relationship.
- Client-provided hotel or owner identifiers must never be trusted as proof of ownership.
- The backend must enforce cancellation permissions regardless of frontend restrictions.

**Allowed Cancellation Permissions:**

| Role                   | Pending Booking           | Confirmed Booking |
| ---------------------- | ------------------------- | ----------------- |
| Customer               | Own bookings only         | Not allowed       |
| Hotel Owner            | Own hotel's bookings only | Not allowed       |
| Platform Administrator | Any booking               | Not allowed       |

**Important:**

- A `confirmed` booking represents a successfully paid reservation.
- Confirmed booking cancellation remains disabled until cancellation deadlines, refund eligibility, and refund handling policies are defined.
- Expired pending bookings are also changed to `cancelled` by the expiration workflow described in Section 9.

---

## 7. Booking Check-in and Check-out

### 7.1 Check-in

Check-in represents the actual arrival of a customer at the hotel.

Rules:

- Only the Hotel Owner can perform check-in.
- The Hotel Owner can check in customers with bookings belonging to their hotel.
- The booking must be `confirmed` (paid).
- Check-in is allowed on or after the booking's `check_in` date (evaluated in the platform timezone) and only once.
- The actual check-in timestamp must be stored in `checked_in_at`.
- Customers cannot perform check-in themselves.
- Platform Administrators cannot perform check-in.

### 7.2 Check-out

Check-out represents the actual departure of a customer from the hotel.

Rules:

- Only the Hotel Owner can perform check-out.
- The Hotel Owner can check out customers with bookings belonging to their hotel.
- The booking must have a valid check-in before check-out.
- A booking can be checked out only once.
- There is no restriction on the check-out date.
- The actual check-out timestamp must be stored in `checked_out_at`.
- Customers cannot perform check-out themselves.
- Platform Administrators cannot perform check-out.

### 7.3 Ownership and Authorization

- The backend must verify that the authenticated Hotel Owner owns the hotel associated with the booking.
- The hotel associated with a booking must be obtained through its room relationship.
- Hotel Owners cannot perform these operations on bookings belonging to other hotels.

---

## 8. Payment Rules

### 8.1 Payment Processing

- Payment processing must be handled through the configured payment provider.
- Payment confirmation must be verified by the backend.
- The backend must not trust payment status submitted by the frontend.
- A booking must not be marked as paid without verified payment confirmation.
- After successful payment verification, the booking can be changed from `pending` to `confirmed` only if the booking is still eligible for confirmation.
- Payment verification and booking confirmation must be handled safely to prevent conflicting concurrent operations.
- A payment session can be started only by the booking's customer, while the booking is `pending` and within its hold period. The charged amount is the booking's total price.

### 8.2 Payment Information

The system tracks:

- Payment status through `is_paid`.
- Payment completion time through `paid_at`.
- Payment intent through `payment_intent_id`.
- Checkout session through `session_id`.
- Refund status through `is_refunded`.
- Refund completion time through `refunded_at`.

### 8.3 Payment Failure and Late Payment

- Payment failure must not result in a booking being incorrectly marked as paid.
- Unpaid pending bookings are subject to the 15-minute expiration rule.
- Failed payments must not result in confirmed reservations.
- The payment webhook must verify successful payments independently of frontend responses.
- If a successful payment notification arrives after the booking's 15-minute hold period, the backend must not confirm the expired booking.
- If the booking has already been cancelled because its hold expired, the backend must not change it back to `confirmed`.
- A successful payment that cannot be associated with a valid confirmed reservation must be handled as a late payment requiring the applicable refund or payment-resolution process.
- Current implementation: the automatic refund flow is not implemented yet. A late payment is not confirmed; the backend logs it (booking id, checkout session id, payment intent and amount) so it can be refunded manually, and responds `200` so the payment provider stops retrying.
- The backend must ensure that payment webhook processing is idempotent so that repeated notifications do not create duplicate payment or refund operations.
- If cancellation and payment confirmation are processed concurrently, only one valid state transition can succeed. A booking that has already been cancelled must never be restored to `confirmed` by a late payment notification.

### 8.4 Refunds

Refund operations must be verified by the backend and reflected in the booking's refund information.

Detailed refund eligibility and cancellation policies are not yet defined.

The current cancellation policy does not allow cancellation of confirmed bookings, so automatic refunds for customer- or owner-initiated confirmed booking cancellations are not currently supported.

---

## 9. Booking Expiration

- When a customer initiates the booking process, the selected room can be temporarily reserved for 15 minutes.
- The temporary reservation prevents other customers from booking the same room during this period.
- The 15-minute hold period is calculated from the booking's `createdAt` timestamp. The duration is configured with the `BOOKING_HOLD_MINUTES` environment variable (15 minutes by default).
- If payment is successfully verified within 15 minutes, the booking can proceed to confirmation.
- If payment is not completed within 15 minutes, the pending booking must no longer block room availability.
- The expiration check is based on the 15-minute duration; no separate `hold_expires_at` column is required.
- There is no separate `expired` booking status.

### 9.1 Lazy Expiration

Expired pending bookings are handled when a customer attempts to create a new booking for the same room.

Before checking room availability and creating a new booking, the backend must:

1. Start a database transaction.
2. Lock the requested room row to prevent concurrent booking operations for the same room.
3. Find pending bookings associated with that room whose `createdAt` timestamp is at least 15 minutes old.
4. Change those expired pending bookings to `cancelled`.
5. Check for overlapping bookings that remain `pending` or `confirmed`.
6. Create a new `pending` booking only if no conflicting active reservation exists.
7. Commit the transaction.

If a conflicting active reservation exists, the new booking request must be rejected and the transaction must be rolled back as appropriate.

The expiration cleanup must be scoped to the requested room rather than unnecessarily updating pending bookings for every room.

### 9.2 Payment and Expiration

- The payment webhook must check whether the booking is still within its 15-minute hold period before confirming it.
- A pending booking that has exceeded the hold period must not be confirmed, even if its expiration cleanup has not yet run.
- If a late successful payment arrives after the hold period, the backend must handle it as a late payment and initiate the applicable refund or payment-resolution process (see the current-implementation note in 8.3).
- A cancelled booking must not be restored to `pending` or `confirmed` merely because a successful payment notification arrives later.

### 9.3 Expiration Enforcement

- Expiration is enforced by the backend, not by frontend timers.
- Expiration cleanup is performed as part of the new booking workflow; a scheduled job or database trigger is not required for this design.
- Confirmed bookings do not expire based on the 15-minute hold duration.
- The PostgreSQL `EXCLUDE` constraint applies to all bookings with `pending` or `confirmed` status. Therefore, expired pending bookings must be changed to `cancelled` before a new overlapping booking can be inserted.

---

## 10. Data Isolation and Authorization

All authorization checks must be enforced on the backend.

### 10.1 Customer Isolation

- Customers can access only their own personal booking information.
- Customers cannot modify another customer's bookings.
- Customers can cancel only their own `pending` bookings.
- Customers cannot cancel `confirmed` bookings.
- Customers cannot access owner or administrator resources.
- Customers can submit hotel registration requests.
- Customers can update and resubmit only their own rejected hotel registration request.

### 10.2 Hotel Owner Isolation

- Owners can access only their own hotel.
- Owners can manage only their hotel's rooms.
- Owners can access only bookings associated with their hotel's rooms.
- Owners cannot modify another hotel's resources.
- Owners can cancel only `pending` bookings associated with their own hotel's rooms.
- Owners cannot cancel bookings belonging to another hotel.
- Owners cannot cancel `confirmed` bookings.
- Owners can perform check-in and check-out only for their own hotel's bookings.
- The backend must derive hotel ownership from the authenticated user and verify it through the booking's room relationship when managing or cancelling bookings.

### 10.3 Administrator Access

- Platform Administrators have centralized management access.
- Only administrators can approve or reject hotel registrations.
- When an administrator approves a hotel, the associated customer's role must be upgraded to `hotel_owner` within the same database transaction as the hotel approval.
- Administrators can access platform-wide booking information.
- Administrators can cancel any `pending` booking.
- Administrators cannot cancel `confirmed` bookings.
- Administrative operations must be protected by role-based authorization.
- Administrators cannot perform hotel check-in or check-out operations.

### 10.4 Security Requirements

- Authentication must be verified before accessing protected resources.
- User identity must come from the verified authentication context.
- Never trust client-provided user IDs or ownership identifiers.
- Every protected operation must verify the relevant permissions.
- Hotel Owner permissions must include resource-level ownership checks.
- Booking cancellation must verify both the booking status and the authenticated user's permission to cancel that booking.
- Frontend restrictions are not a replacement for backend authorization.

---

## 11. Dashboard and Analytics Rules

### 11.1 Customer Dashboard

Customers can access their personal booking information.

### 11.2 Hotel Owner Dashboard

Hotel owners can access statistics related to their own hotel, including:

- Total rooms.
- Available rooms.
- Occupied rooms.
- Total bookings.
- Pending bookings.
- Revenue.
- Check-ins.
- Check-outs.

All statistics must be calculated using data associated with the authenticated owner's hotel. The hotel is derived from the authenticated user, never from a client-provided identifier.

"Today" is evaluated in the platform timezone (`DASHBOARD_TIMEZONE`). Every room is counted in exactly one state, by priority: occupied, then maintenance or unavailable, then reserved, then held, then available. So the room states always add up to the total number of rooms.

| Metric                    | Definition                                                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Occupied room             | A room with a booking that was checked in (`checked_in_at` set) and not yet checked out (`checked_out_at` empty).     |
| Reserved room             | Room status `available`, not occupied, with a `confirmed` booking covering today whose guest has not arrived yet.     |
| Held room                 | Room status `available`, not occupied or reserved, with a `pending` booking covering today whose hold is still valid. |
| Available room            | Room status `available`, not occupied, with no `confirmed` booking and no valid hold covering today.                  |
| Maintenance / unavailable | Rooms with status `maintenance` or `unAvailable`, reported separately.                                                |
| Occupancy rate            | Occupied rooms divided by the rooms that can be operated (total rooms minus `maintenance` and `unAvailable` rooms).   |
| Total bookings            | `confirmed` bookings only.                                                                                            |
| Pending bookings          | `pending` bookings whose hold is still valid.                                                                         |
| Revenue                   | Sum of `total_price` of paid bookings (`is_paid`). Refunds are not deducted for now.                                  |
| Check-ins / check-outs    | Counted from the actual `checked_in_at` and `checked_out_at` timestamps in the last 365 days.                         |

Charts and lists:

- Bookings chart: `confirmed` bookings counted by creation date (week, month or year). `pending` and `cancelled` bookings are excluded.
- Revenue chart: total price of paid bookings grouped by payment date (last 7 days, last 30 days or last 12 months). Refunds are not deducted for now.
- Recent bookings: the latest 5 bookings by default (maximum 20), newest first, limited to `confirmed` bookings and `pending` bookings with a valid hold. Each entry shows the booking id, customer name, room, check-in and check-out dates, amount and status only; no email, phone or other contact details.

### 11.3 Platform Administrator Dashboard

Platform administrators can access platform-wide statistics and management information.

The platform-wide dashboard uses the same metric definitions as the hotel owner dashboard (11.2), applied across all rooms and bookings of all hotels instead of one hotel. In addition to the 11.2 metrics it shows:

- Approved hotels: the number of hotels with `approved` status.
- Pending hotel requests: the number of hotels with `pending` status, waiting for an administrator's decision.

The room availability breakdown, the bookings chart and the revenue chart follow the same rules as in 11.2, calculated platform-wide.

All dashboard data must respect authorization and data isolation rules.

---

## 12. General System Rules

- All incoming requests must be validated.
- All business rules must be enforced on the backend.
- Database constraints must protect data integrity.
- Critical operations should use database transactions.
- Unauthorized operations must be rejected.
- Invalid state transitions must be rejected.
- Sensitive information must not be exposed through API responses.
- Errors must be handled consistently.
- Hotel and booking data must remain isolated according to user permissions.
- Booking cancellation and payment confirmation must use safe state transitions to prevent conflicting updates.
- Only `pending` bookings can be cancelled under the current cancellation policy.

---

## 13. Pending Business Decisions

The following details require final decisions before implementing the corresponding features.

| Topic                                | Decision Required                                                                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Confirmed Booking Cancellation       | What are the cancellation rules and deadlines for confirmed bookings? Confirmed booking cancellation is currently disabled for all roles. |
| Confirmed Booking Status Transitions | What are the exact rules for moving a `confirmed` booking to `cancelled`, including cancellation deadlines and refund handling?           |
| Room Updates                         | What happens to existing bookings if a room's price or capacity changes?                                                                  |
| Payment                              | How are late payments refunded automatically, and which additional payment failure scenarios need handling?                               |
| Refunds                              | What are the refund eligibility rules?                                                                                                    |
| Dashboard Revenue                    | Should refunded bookings be deducted from the dashboard revenue? (Currently refunds are ignored.)                                         |

**Already Decided:**

- Only customers can create bookings (Section 6.1).
- Customers can cancel their own `pending` bookings only.
- Hotel Owners can cancel `pending` bookings associated with their own hotels only.
- Platform Administrators can cancel any `pending` booking.
- No role can cancel a `confirmed` booking under the current cancellation policy.
- Cancellation must update the booking only while its status is `pending`.
- Check-in and check-out rules (Section 7).
- Booking price includes tax (Section 6.5).
- Dashboard metrics (Sections 11.2 and 11.3).

These decisions should be documented before implementing the related business logic.

---

## 14. Document Information

| Field        | Value                        |
| ------------ | ---------------------------- |
| Project Name | Stayra                       |
| Project Type | Multi-Hotel Booking Platform |
| Document     | Business Rules               |
| Status       | Updated Draft                |
| Backend      | Node.js, Express.js          |
| ORM          | Sequelize                    |
| Database     | PostgreSQL                   |
