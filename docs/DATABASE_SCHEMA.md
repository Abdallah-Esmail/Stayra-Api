# Stayra – Database Schema

**Project:** Stayra  
**Project Type:** Multi-Hotel Booking Platform  
**Database:** PostgreSQL  
**ORM:** Sequelize  
**Status:** Approved Schema

---

## 1. Database Overview

Stayra uses a relational database to support a multi-hotel booking platform. Customers can browse approved hotels and book rooms across the platform, while each hotel owner can manage only their own hotel and its resources.

| Table           | Description                                                |
| --------------- | ---------------------------------------------------------- |
| `Users`         | Customer, hotel owner, and platform administrator accounts |
| `Hotels`        | Hotel information, ownership, and approval status          |
| `Rooms`         | Rooms belonging to individual hotels                       |
| `Bookings`      | Customer reservations and payment information              |
| `SequelizeMeta` | Internal Sequelize migration tracking table                |

`SequelizeMeta` is managed by Sequelize and is not part of the application's business data.

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    Users ||--o| Hotels : owns
    Users ||--o{ Bookings : makes
    Hotels ||--|{ Rooms : contains
    Rooms ||--o{ Bookings : receives

    Users {
        UUID id PK
        VARCHAR firstName
        VARCHAR lastName
        VARCHAR email UK
        VARCHAR phone
        VARCHAR password
        ENUM role
        TIMESTAMPTZ passwordChangedAt
        VARCHAR passwordResetCode
        TIMESTAMPTZ passwordResetExpires
        BOOLEAN passwordResetVerified
        BOOLEAN active
        TIMESTAMPTZ createdAt
        TIMESTAMPTZ updatedAt
    }

    Hotels {
        UUID id PK
        UUID owner_id FK,UK
        VARCHAR name
        VARCHAR slug UK
        TEXT description
        VARCHAR address
        VARCHAR city
        VARCHAR country
        VARCHAR phone
        VARCHAR email
        VARCHAR main_image
        TEXT image_urls
        TEXT amenities
        ENUM status
        TEXT rejection_reason
        TIMESTAMPTZ createdAt
        TIMESTAMPTZ updatedAt
    }

    Rooms {
        UUID id PK
        UUID hotel_id FK
        VARCHAR room_number
        ENUM type
        NUMERIC price_per_night
        INTEGER capacity
        ENUM status
        TEXT description
        TEXT amenities
        VARCHAR main_image
        TEXT image_urls
        TIMESTAMPTZ createdAt
    }

    Bookings {
        UUID id PK
        UUID user_id FK
        UUID room_id FK
        DATE check_in
        DATE check_out
        TIMESTAMPTZ checked_in_at
        TIMESTAMPTZ checked_out_at
        INTEGER guests_count
        NUMERIC total_price
        ENUM status
        BOOLEAN is_paid
        TIMESTAMPTZ paid_at
        VARCHAR payment_intent_id
        VARCHAR session_id
        BOOLEAN is_refunded
        TIMESTAMPTZ refunded_at
        TIMESTAMPTZ createdAt
    }
```

### Relationship Summary

| Relationship         | Cardinality        | Description                                 |
| -------------------- | ------------------ | ------------------------------------------- |
| `Users` → `Hotels`   | One-to-zero-or-one | Each user can own at most one hotel (a customer with a pending or rejected registration, or a hotel owner)  |
| `Users` → `Bookings` | One-to-many        | A customer can make multiple bookings       |
| `Hotels` → `Rooms`   | One-to-many        | A hotel can contain multiple rooms          |
| `Rooms` → `Bookings` | One-to-many        | A room can have multiple bookings over time |

The `Users` to `Hotels` ownership relationship is optional from the user's side because customers and admins do not need to own a hotel. Every hotel must have exactly one owner.

## 3. Tables Definition

### 3.1. Users

Stores all platform accounts, including customers, hotel owners, and platform administrators.

| Column                  | PostgreSQL Type | Constraints                  | Description                         |
| ----------------------- | --------------- | ---------------------------- | ----------------------------------- |
| `id`                    | UUID            | PK, NOT NULL                 | User identifier                     |
| `firstName`             | VARCHAR         | NOT NULL                     | User's first name                   |
| `lastName`              | VARCHAR         | NOT NULL                     | User's last name                    |
| `email`                 | VARCHAR         | UNIQUE, NOT NULL             | User's email address                |
| `phone`                 | VARCHAR         | NULL                         | User's phone number                 |
| `password`              | VARCHAR         | NOT NULL                     | Hashed password                     |
| `role`                  | ENUM            | NOT NULL, DEFAULT `customer` | User role                           |
| `passwordChangedAt`     | TIMESTAMPTZ     | NULL                         | Last password change timestamp      |
| `passwordResetCode`     | VARCHAR         | NULL                         | Password reset verification code    |
| `passwordResetExpires`  | TIMESTAMPTZ     | NULL                         | Password reset code expiration      |
| `passwordResetVerified` | BOOLEAN         | DEFAULT FALSE                | Whether the reset code was verified |
| `active`                | BOOLEAN         | DEFAULT TRUE                 | Whether the account is active       |
| `createdAt`             | TIMESTAMPTZ     | NOT NULL                     | Record creation timestamp           |
| `updatedAt`             | TIMESTAMPTZ     | NOT NULL                     | Record update timestamp             |

#### User Role ENUM

- `customer`
- `hotel_owner`
- `admin`

#### User Business Rules

- Customers can browse approved hotels and make bookings across different hotels.
- Only customers can create bookings. Hotel owners and platform administrators cannot.
- A user can own one hotel only. A customer who submitted a hotel registration keeps the `customer` role until the hotel is approved; approval upgrades the role to `hotel_owner` in the same transaction.
- Platform administrators have centralized platform-management permissions.
- Customers can access only their own booking records.
- Hotel owners must not access another hotel's resources.

### 3.2. Hotels

Stores hotel information and associates each hotel with its owner.

| Column             | PostgreSQL Type | Constraints                       | Description                                 |
| ------------------ | --------------- | --------------------------------- | ------------------------------------------- |
| `id`               | UUID            | PK, NOT NULL                      | Hotel identifier                            |
| `owner_id`         | UUID            | FK → `Users.id`, UNIQUE, NOT NULL | Hotel owner                                 |
| `name`             | VARCHAR         | NOT NULL                          | Hotel name                                  |
| `slug`             | VARCHAR         | UNIQUE, NOT NULL                  | Unique hotel URL identifier                 |
| `description`      | TEXT            | NOT NULL                          | Hotel description                           |
| `address`          | VARCHAR         | NOT NULL                          | Street address                              |
| `city`             | VARCHAR         | NOT NULL                          | Hotel city                                  |
| `country`          | VARCHAR         | NOT NULL                          | Hotel country                               |
| `phone`            | VARCHAR         | NOT NULL                          | Hotel contact phone                         |
| `email`            | VARCHAR         | NOT NULL                          | Hotel contact email                         |
| `main_image`       | VARCHAR         | NOT NULL                          | Main hotel image URL                        |
| `image_urls`       | TEXT            | NULL                              | Additional hotel image URLs                 |
| `amenities`        | TEXT            | NULL                              | Hotel amenities                             |
| `status`           | ENUM            | NOT NULL, DEFAULT `pending`       | Hotel approval status                       |
| `rejection_reason` | TEXT            | NULL                              | Reason for rejecting the hotel registration |
| `createdAt`        | TIMESTAMPTZ     | NOT NULL                          | Record creation timestamp                   |
| `updatedAt`        | TIMESTAMPTZ     | NOT NULL                          | Record update timestamp                     |

#### Hotel Status ENUM

- `pending`
- `approved`
- `rejected`

#### Hotel Ownership Rules

- Every hotel must have one associated owner.
- `owner_id` is unique, so one user cannot own multiple hotels.
- A hotel owner cannot manage another owner's hotel.
- Hotel ownership and authorization must be checked on the backend.

#### Hotel Approval Rules

- Newly registered hotels start with `pending` status.
- Only hotels with `approved` status can appear in customer-facing listings.
- Only approved hotels can receive new bookings.
- Rejected hotels must not appear in customer-facing listings.
- `rejection_reason` stores the reason when a hotel registration is rejected.
- This schema does not include `approved_by` or `approved_at` columns.

### 3.3. Rooms

Stores room information. Each room belongs to exactly one hotel through `hotel_id`.

| Column            | PostgreSQL Type | Constraints                   | Description                  |
| ----------------- | --------------- | ----------------------------- | ---------------------------- |
| `id`              | UUID            | PK, NOT NULL                  | Room identifier              |
| `hotel_id`        | UUID            | FK → `Hotels.id`, NOT NULL    | Hotel that owns the room     |
| `room_number`     | VARCHAR         | NOT NULL                      | Room number within its hotel |
| `type`            | ENUM            | NOT NULL                      | Room type                    |
| `price_per_night` | NUMERIC         | NOT NULL                      | Price per night              |
| `capacity`        | INTEGER         | NOT NULL                      | Maximum guest capacity       |
| `status`          | ENUM            | NOT NULL, DEFAULT `available` | Room status                  |
| `description`     | TEXT            | NULL                          | Room description             |
| `amenities`       | TEXT            | NULL                          | Room amenities               |
| `main_image`      | VARCHAR         | NOT NULL                      | Main room image URL          |
| `image_urls`      | TEXT            | NULL                          | Additional room image URLs   |
| `createdAt`       | TIMESTAMPTZ     | NOT NULL                      | Record creation timestamp    |

#### Room Status ENUM

- `available`
- `maintenance`
- `unAvailable`

#### Room Number Constraint

Room numbers are unique within each hotel, not across the entire platform.

```sql
UNIQUE (hotel_id, room_number)
```

This allows different hotels to have rooms with the same room number. For example, multiple hotels can each have a room numbered `101`.

#### Room Business Rules

- Every room must belong to one hotel.
- Hotel owners can manage rooms belonging only to their own hotel.
- Room capacity must be greater than zero.
- Room price must not be negative.
- Room availability must be checked against active reservations before a new booking is created.

### 3.4. Bookings

Stores customer reservations, stay dates, booking status, and payment information.

A booking references a room. The associated hotel is obtained through the room's `hotel_id`; therefore, `Bookings` does not store a separate `hotel_id`.

| Column              | PostgreSQL Type | Constraints                 | Description                         |
| ------------------- | --------------- | --------------------------- | ----------------------------------- |
| `id`                | UUID            | PK, NOT NULL                | Booking identifier                  |
| `user_id`           | UUID            | FK → `Users.id`, NOT NULL   | Customer who made the booking       |
| `room_id`           | UUID            | FK → `Rooms.id`, NOT NULL   | Reserved room                       |
| `check_in`          | DATE            | NOT NULL                    | Planned check-in date               |
| `check_out`         | DATE            | NOT NULL                    | Planned check-out date              |
| `checked_in_at`     | TIMESTAMPTZ     | NULL                        | Actual check-in timestamp           |
| `checked_out_at`    | TIMESTAMPTZ     | NULL                        | Actual check-out timestamp          |
| `guests_count`      | INTEGER         | NOT NULL                    | Number of guests                    |
| `total_price`       | NUMERIC         | NOT NULL                    | Total booking price (tax-inclusive)                 |
| `status`            | ENUM            | NOT NULL, DEFAULT `pending` | Booking status                      |
| `is_paid`           | BOOLEAN         | DEFAULT FALSE               | Whether payment was completed       |
| `paid_at`           | TIMESTAMPTZ     | NULL                        | Payment completion timestamp        |
| `payment_intent_id` | VARCHAR         | NULL                        | Payment provider intent identifier  |
| `session_id`        | VARCHAR         | NULL                        | Payment checkout session identifier |
| `is_refunded`       | BOOLEAN         | DEFAULT FALSE               | Whether the payment was refunded    |
| `refunded_at`       | TIMESTAMPTZ     | NULL                        | Refund timestamp                    |
| `createdAt`         | TIMESTAMPTZ     | NOT NULL                    | Record creation timestamp           |

#### Booking Status ENUM

- `pending`
- `confirmed`
- `cancelled`

#### Booking-to-Hotel Lookup

The hotel associated with a booking is obtained through the following relationship:

```text
Bookings.room_id
    → Rooms.id
    → Rooms.hotel_id
    → Hotels.id
```

No `hotel_id` column is required in `Bookings`.

#### Booking Hold Rules

- A new booking starts with `pending` status.
- A pending booking temporarily holds the room for 15 minutes (configured with the `BOOKING_HOLD_MINUTES` environment variable, 15 minutes by default).
- The hold expiration is calculated in the backend using the booking's `createdAt` timestamp.
- No separate `hold_expires_at` column is required.
- A pending booking is considered active only while its 15-minute hold period has not expired.
- A pending booking whose 15-minute period has expired must no longer block room availability.
- An expired pending booking must be changed to `cancelled` before a new overlapping booking is inserted.
- A confirmed booking remains active regardless of its creation time.
- Cancelled bookings do not block room availability.

#### Booking Business Rules

- A booking must belong to a valid customer and a valid room.
- Only users with the `customer` role can create bookings.
- `check_out` must be later than `check_in`.
- `guests_count` must be greater than zero.
- `guests_count` must not exceed the room's capacity.
- `total_price` must not be negative.
- `total_price` is calculated by the backend as the number of nights multiplied by the room's `price_per_night`. The room price already includes tax, so no additional tax is added.
- A room must not have overlapping active reservations.
- New bookings are allowed only for rooms belonging to approved hotels.
- Booking availability and ownership checks must be enforced on the backend.

## 4. Database Constraints

The following constraints protect data integrity.

> **Implementation status:** the CHECK constraints, the `btree_gist` extension and the EXCLUDE constraint below are the approved target. They are added through a dedicated migration. Until then the backend enforces the same rules itself (room lock, overlap check, validation), and any legacy trigger-based overlap check is dropped when the migration is applied.

### 4.1. Primary Key, Foreign Key, and Unique Constraints

| Table      | Constraint                            | Purpose                                   |
| ---------- | ------------------------------------- | ----------------------------------------- |
| `Users`    | Primary key on `id`                   | Unique user identification                |
| `Users`    | UNIQUE on `email`                     | Prevent duplicate email accounts          |
| `Hotels`   | Primary key on `id`                   | Unique hotel identification               |
| `Hotels`   | FK on `owner_id` → `Users.id`         | Every hotel references an existing owner  |
| `Hotels`   | UNIQUE on `owner_id`                  | Enforce one hotel per owner               |
| `Hotels`   | UNIQUE on `slug`                      | Ensure unique hotel URLs                  |
| `Rooms`    | Primary key on `id`                   | Unique room identification                |
| `Rooms`    | FK on `hotel_id` → `Hotels.id`        | Every room belongs to an existing hotel   |
| `Rooms`    | UNIQUE on (`hotel_id`, `room_number`) | Unique room numbers within each hotel     |
| `Bookings` | Primary key on `id`                   | Unique booking identification             |
| `Bookings` | FK on `user_id` → `Users.id`          | Every booking references an existing user |
| `Bookings` | FK on `room_id` → `Rooms.id`          | Every booking references an existing room |

### 4.2. CHECK Constraints

The following CHECK constraints are added to the database.

| Table      | Constraint                          | Condition              |
| ---------- | ----------------------------------- | ---------------------- |
| `Rooms`    | `rooms_capacity_positive`           | `capacity > 0`         |
| `Rooms`    | `rooms_price_non_negative`          | `price_per_night >= 0` |
| `Bookings` | `bookings_dates_valid`              | `check_out > check_in` |
| `Bookings` | `bookings_guests_positive`          | `guests_count > 0`     |
| `Bookings` | `bookings_total_price_non_negative` | `total_price >= 0`     |

#### SQL Definitions

```sql
ALTER TABLE "Rooms"
ADD CONSTRAINT "rooms_capacity_positive"
CHECK ("capacity" > 0);

ALTER TABLE "Rooms"
ADD CONSTRAINT "rooms_price_non_negative"
CHECK ("price_per_night" >= 0);

ALTER TABLE "Bookings"
ADD CONSTRAINT "bookings_dates_valid"
CHECK ("check_out" > "check_in");

ALTER TABLE "Bookings"
ADD CONSTRAINT "bookings_guests_positive"
CHECK ("guests_count" > 0);

ALTER TABLE "Bookings"
ADD CONSTRAINT "bookings_total_price_non_negative"
CHECK ("total_price" >= 0);
```

### 4.3. EXCLUDE Constraint – Prevent Overlapping Bookings

PostgreSQL uses a GiST exclusion constraint to prevent overlapping reservation date ranges for the same room.

First, enable the `btree_gist` extension:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
```

Then add the exclusion constraint:

```sql
ALTER TABLE "Bookings"
ADD CONSTRAINT "bookings_no_overlapping_dates"
EXCLUDE USING GIST (
    "room_id" WITH =,
    daterange("check_in", "check_out", '[)') WITH &&
)
WHERE ("status" IN ('pending', 'confirmed'));
```

The `[)` range means the check-in date is included and the check-out date is excluded. Therefore, one booking can check out on the same date another booking checks in.

The constraint applies to `pending` and `confirmed` bookings. Cancelled bookings do not block room availability.

**Important implementation details:**

- PostgreSQL exclusion constraints cannot dynamically ignore pending bookings based on whether 15 minutes have elapsed since `createdAt`.
- The constraint therefore includes every booking whose status is `pending` or `confirmed`, regardless of the pending booking's age.
- The backend must change expired pending bookings to `cancelled` before inserting a new overlapping booking.
- The expiration cleanup must be scoped to the requested room.
- The cleanup and new booking insertion must be performed safely within a database transaction.
- The database constraint remains the final protection against overlapping active reservations.

### 4.4. Additional Validation Rules

The application and the constraints defined above must enforce:

- `check_out > check_in`.
- `guests_count > 0`.
- `total_price >= 0`.
- `capacity > 0`.
- `price_per_night >= 0`.
- No overlapping active reservations for the same room.
- Only approved hotels can receive new bookings.
- Only rooms with `available` status can receive new bookings.
- A pending booking cannot be confirmed after its 15-minute hold period.

Rules involving room capacity, hotel approval, room status, and the 15-minute pending hold are enforced by backend business logic.

## 5. Database Indexes

The following indexes are recommended for common lookup and filtering operations.

| Table      | Index                                | Purpose                                                          |
| ---------- | ------------------------------------ | ---------------------------------------------------------------- |
| `Users`    | UNIQUE (`email`)                     | User login and duplicate prevention                              |
| `Hotels`   | UNIQUE (`owner_id`)                  | Owner-to-hotel lookup and ownership constraint                   |
| `Hotels`   | UNIQUE (`slug`)                      | Hotel lookup by URL slug                                         |
| `Hotels`   | (`status`, `city`)                   | Filter approved hotels by city                                   |
| `Rooms`    | (`hotel_id`)                         | Retrieve rooms belonging to a hotel                              |
| `Rooms`    | UNIQUE (`hotel_id`, `room_number`)   | Room number uniqueness within a hotel                            |
| `Rooms`    | (`hotel_id`, `status`)               | Filter rooms by hotel and status                                 |
| `Bookings` | (`user_id`)                          | Retrieve a customer's bookings                                   |
| `Bookings` | (`room_id`, `check_in`, `check_out`) | Support room availability checks                                 |
| `Bookings` | (`room_id`, `status`, `createdAt`)   | Find pending bookings and process expiration for a specific room |
| `Bookings` | GiST exclusion index                 | Enforce non-overlapping booking date ranges                      |

Unique constraints generally create their corresponding unique indexes in PostgreSQL. The exclusion constraint also creates its supporting GiST index. Avoid creating duplicate indexes for the same purpose.

## 6. Data Isolation and Authorization

All hotel-level access restrictions must be enforced by the backend.

| Actor          | Allowed Access                                                       |
| -------------- | -------------------------------------------------------------------- |
| Customer       | Browse approved hotels and their rooms; view and manage own bookings |
| Hotel Owner    | Manage own hotel, its rooms, and bookings associated with its rooms  |
| Platform Admin | Centrally manage users, hotels, and platform data                    |

### Authorization Requirements

- Never trust a client-provided `owner_id` or `hotel_id` as proof of ownership.
- Derive the authenticated user's identity from the verified authentication context.
- For hotel-owner operations, verify that the requested hotel belongs to the authenticated owner.
- For room operations, verify that the room belongs to the owner's hotel.
- For booking operations, verify the booking's associated room and hotel before allowing hotel-owner access.
- Customers must only access their own personal booking records.
- Customer-facing hotel and room listings must exclude hotels that are not approved.
- Only the Hotel Owner can perform customer check-in and check-out for bookings belonging to their hotel.
- The Platform Admin cannot perform hotel operational check-in or check-out actions.

## 7. Timestamps

The schema preserves the timestamp columns in the approved design.

| Table      | Timestamp Columns        |
| ---------- | ------------------------ |
| `Users`    | `createdAt`, `updatedAt` |
| `Hotels`   | `createdAt`, `updatedAt` |
| `Rooms`    | `createdAt`              |
| `Bookings` | `createdAt`              |

No additional `updatedAt` columns are introduced for `Rooms` or `Bookings` in this schema.

The booking hold duration is calculated using `Bookings.createdAt`; no separate hold expiration timestamp is stored.

## 8. Sequelize Implementation Notes

- Use Sequelize models to represent the database tables.
- Use migrations to create and modify database structures.
- Define foreign-key relationships through Sequelize associations and database constraints.
- Configure `Users` to `Hotels` as a one-to-one ownership association.
- Configure `Hotels` to `Rooms` as a one-to-many association.
- Configure `Users` to `Bookings` as a one-to-many association.
- Configure `Rooms` to `Bookings` as a one-to-many association.
- Create the PostgreSQL `CHECK` and `EXCLUDE` constraints through Sequelize migrations.
- Enable the PostgreSQL `btree_gist` extension before creating the exclusion constraint.
- Keep business logic and authorization checks in the backend service/controller layer rather than relying only on frontend restrictions.

### 8.1. Booking Creation Transaction

Creating a booking must be handled within a database transaction to prevent conflicting concurrent requests.

The backend must perform the following operations in order:

1. Start a database transaction.
2. Lock the requested room row using `SELECT ... FOR UPDATE`.
3. Verify that the room exists, belongs to an approved hotel, and has `available` status.
4. Cancel expired pending bookings for that room.
5. Check for overlapping bookings that remain `pending` or `confirmed`.
6. Create the new booking with `pending` status if no conflict exists.
7. Commit the transaction.

The expiration cleanup must use the booking's `createdAt` timestamp and the 15-minute hold duration.

Example expiration query:

```sql
UPDATE "Bookings"
SET "status" = 'cancelled'
WHERE "room_id" = :roomId
  AND "status" = 'pending'
  AND "createdAt" <= NOW() - INTERVAL '15 minutes';
```

The query must execute inside the same transaction used for the room lock, availability check, and new booking insertion.

Implementation note: `createdAt` is written by the application (Sequelize), so the backend compares it with the application clock (now minus `BOOKING_HOLD_MINUTES`) instead of the database `NOW()`. The effect is the same as the example query.

If a conflicting active booking exists, the new booking must not be created.

### 8.2. Payment Confirmation Transaction

Payment webhook processing must verify the payment provider's notification and confirm the booking safely.

Before changing a booking from `pending` to `confirmed`, the backend must:

1. Verify the payment notification and its authenticity.
2. Retrieve the associated booking and room.
3. Lock the room row using the same locking strategy used during booking creation.
4. Verify that the booking is still `pending`.
5. Verify that the booking's `createdAt` timestamp is within the 15-minute hold period.
6. Ensure that no conflicting confirmed reservation exists.
7. Mark the booking as paid and set its payment completion timestamp.
8. Change the booking status to `confirmed`.
9. Commit the transaction.

If the hold period has expired, the booking must not be confirmed, even if its status has not yet been changed to `cancelled` by a later booking request.

A successful payment that cannot result in a valid confirmed reservation must be handled through the applicable late-payment refund or payment-resolution process. Until the refund flow is implemented, such a payment is not confirmed; it is logged (booking id, session id, payment intent, amount) so it can be refunded manually.

Webhook processing must be idempotent to prevent duplicate payment or refund operations when the provider retries notifications. The booking is re-read inside the transaction with a row lock, and processing stops if `is_paid` is already true.

## 9. Future Considerations

The current schema is designed for the approved project scope. Possible future extensions include:

- Reviews and ratings.
- Promotional offers and discounts.
- Advanced reporting and analytics.
- Notifications and email integrations.
- Additional payment methods.
- Advanced booking policies.
- Hotel staff management, if introduced in a future version.

These features are not included in the current schema.

---

## 10. Document Information

| Field        | Value                        |
| ------------ | ---------------------------- |
| Project Name | Stayra                       |
| Project Type | Multi-Hotel Booking Platform |
| Document     | Database Schema              |
| Database     | PostgreSQL                   |
| ORM          | Sequelize                    |
| Status       | Approved                     |
| Architecture | Multi-Hotel Platform         |
