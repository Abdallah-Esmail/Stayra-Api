# Stayra – Authentication & Authorization

## 1. Introduction

This document describes the authentication and authorization system used in the Stayra platform.

The system is responsible for:

- User registration and authentication.
- Password management and recovery.
- Access control based on user roles.
- Protecting private routes and resources.
- Enforcing resource ownership and data isolation.

Authentication determines who the user is, while authorization determines what the user is allowed to do.

For hotel operations and booking-related business rules, refer to `BUSINESS_RULES.md`.

For database structure and user fields, refer to `DATABASE_SCHEMA.md`.

---

## 2. User Roles & Permissions

Stayra supports three user roles:

| Role          | Description                                                                                |
| ------------- | ------------------------------------------------------------------------------------------ |
| `customer`    | Searches for approved hotels, makes bookings, and can submit a hotel registration request. |
| `hotel_owner` | A customer whose hotel registration was approved; manages that one hotel.                  |
| `admin`       | Manages platform-wide resources and approves or rejects hotel registrations.               |

### 2.1 Customer

Customers can:

- Register and log in.
- Browse approved hotels and their rooms.
- Create bookings.
- View and manage their own bookings.
- Manage their own accounts.
- Submit one hotel registration request.
- Update and resubmit their own rejected hotel registration request.

A customer keeps the `customer` role while their hotel registration is pending or rejected.

Customers cannot access other customers' private information or hotel management resources, except for updating their own rejected hotel registration request.

### 2.2 Hotel Owner

A Hotel Owner is a customer whose hotel registration was approved by a Platform Admin. The `hotel_owner` role is never assigned at sign-up.

Hotel Owners can:

- Log in.
- Manage their own hotel information.
- Manage rooms belonging to their hotel.
- View and manage bookings associated with their hotel.
- Perform customer check-in and check-out for their hotel.

Hotel Owners cannot:

- Register or own more than one hotel.
- Access another owner's hotel resources.
- Change their hotel's approval status.
- Approve or reject hotel registrations.
- Access platform administration resources.
- Create bookings (booking is reserved for customers).

**Important:** A hotel must be approved by the Platform Admin before becoming visible to customers.

### 2.3 Platform Admin

Platform Admins can:

- Manage platform users.
- View registered hotels.
- Approve or reject hotel registrations.
- Access platform-wide administration resources.
- Monitor platform-wide hotel and booking information.

Approving a hotel upgrades its owner's role from `customer` to `hotel_owner` in the same database transaction. Rejecting a hotel requires a rejection reason and does not change the user's role.

Platform Admins cannot perform customer check-in or check-out. These operations are reserved for the Hotel Owner. Platform Admins also cannot create bookings.

---

## 3. Registration

### 3.1 Customer Registration

The backend must:

1. Validate the submitted registration data.
2. Ensure the email address is not already registered.
3. Hash the password before storing it.
4. Assign the `customer` role on the backend.
5. Create the user account.

### 3.2 Hotel Registration and Owner Role

There is no separate hotel owner sign-up. A hotel owner is a customer whose hotel registration has been approved.

The process consists of:

1. The user registers as a customer (see 3.1).
2. The authenticated customer submits one hotel registration request.
3. The backend creates the hotel with `pending` status. The user's role remains `customer`.
4. A Platform Admin reviews the request:
   - **Approve:** the hotel status becomes `approved` and the user's role becomes `hotel_owner`, in the same database transaction. If either operation fails, both are rolled back.
   - **Reject:** the hotel status becomes `rejected`, the admin must provide a rejection reason, and the user remains a `customer`.
5. A customer whose hotel was rejected can update it and resubmit it. The hotel returns to `pending` status.

Hotel registration statuses:

- `pending`
- `approved`
- `rejected`

Each customer can submit only one hotel, and a Hotel Owner can own only one hotel.

Unapproved hotels must not be publicly visible or accept customer bookings.

### 3.3 Admin Account Creation

Admin accounts must be created through a secure administrative process.

Public registration must never allow users to assign themselves the `admin` role.

The backend must determine the assigned role and must never trust a role value submitted by the client.

---

## 4. Login

Users authenticate using their registered email address and password.

The login process:

1. Receive the email and password.
2. Validate the submitted credentials.
3. Find the user by email.
4. Compare the submitted password with the stored password hash.
5. Ensure the account is active.
6. Generate a signed JWT Access Token.
7. Store the token in an HTTP-only cookie.
8. Return the appropriate response.

Invalid credentials must return a generic authentication error without revealing whether the email exists.

---

## 5. Authentication Strategy

Stayra uses JSON Web Tokens (JWT) with HTTP-only cookies.

The platform uses a single Access Token strategy. Refresh Tokens are not implemented.

### 5.1 Access Token

After successful authentication, the backend generates a signed JWT containing:

- User ID (`id`).
- Issued-at timestamp (`iat`).
- Expiration timestamp (`exp`).

**Token expiration:** 7 days.

The role is not stored in the token. The authentication middleware reads the user (and role) from the database on every request, so a role upgrade after hotel approval takes effect immediately, without logging in again.

The JWT signing secret must be stored in environment variables and must never be exposed to the frontend.

### 5.2 HTTP-only Cookie

The JWT Access Token is stored in an HTTP cookie instead of `localStorage` or `sessionStorage`.

Cookie configuration:

| Property   | Configuration         |
| ---------- | --------------------- |
| `httpOnly` | `true`                |
| `secure`   | `true` in production  |
| `sameSite` | Depends on deployment |
| `maxAge`   | 7 days                |
| `path`     | `/`                   |

The cookie lifetime must be consistent with the JWT expiration.

The `sameSite` configuration must match the actual frontend and backend deployment architecture:

- `lax` when same-site cookie behavior is supported.
- `none` with `secure: true` when cross-site cookie requests are required.

### 5.3 CORS & Cookie Requests

The backend must:

- Configure CORS with the exact frontend origin.
- Enable credentials in CORS.
- Read the token from the configured cookie.
- Verify the token before granting access to protected routes.

The frontend must include credentials in API requests when necessary.

The frontend must not attempt to read the HTTP-only token using JavaScript.

CORS controls browser cross-origin requests. It does not prevent direct API requests from tools or server-to-server clients.

### 5.4 Authentication Middleware

Protected backend routes must use authentication middleware.

The middleware must:

1. Read the token from the configured cookie.
2. Verify the JWT signature.
3. Validate token expiration.
4. Retrieve the authenticated user.
5. Ensure the account is active.
6. Attach the authenticated user to the request.

If authentication fails, the request must be rejected.

---

## 6. Authorization

Authorization must always be enforced by the backend.

Frontend route protection is useful for navigation and user experience, but it does not replace backend authorization.

### 6.1 Role-Based Access Control

Protected routes must verify that the authenticated user has the required role.

Examples:

- Customer routes require `customer`. Creating a booking requires `customer` (hotel owners and admins cannot create bookings).
- Submitting and resubmitting a hotel registration require `customer`.
- Reading or updating one's own hotel requires `customer` or `hotel_owner`. A customer may update it only while it is rejected.
- Hotel management routes (rooms, hotel bookings, check-in, check-out and the hotel dashboard) require `hotel_owner`.
- Platform administration routes (including the platform-wide dashboard) require `admin`.

Users must not gain permissions by modifying frontend state, request bodies, query parameters, or URL parameters.

### 6.2 Resource Ownership

Role verification alone is not sufficient. The backend must also verify ownership of the requested resource.

Examples:

- Customers can access only their own bookings.
- Customers can update only their own rejected hotel registration.
- Hotel Owners can access only their own hotel.
- Hotel Owners can manage only rooms belonging to their hotel.
- Hotel Owners can access and manage only bookings associated with their hotel.

A user's hotel (as a customer with a registration or as a Hotel Owner) must be retrieved using the authenticated user's ID, not an untrusted owner ID supplied by the client.

### 6.3 Hotel Approval Restrictions

The backend must ensure that:

- Only approved hotels are publicly visible.
- Pending and rejected hotels cannot receive customer bookings.
- Rooms belonging to unapproved hotels cannot be booked.
- Hotel Owners can manage their approved hotel's information, and customers can update their hotel only while its registration is rejected.
- Nobody except a Platform Admin can change a hotel's approval status.
- Updating hotel information must never make an unapproved hotel publicly visible.

---

## 7. Password Management

### 7.1 Password Hashing

Passwords must never be stored as plain text.

Stayra uses `bcryptjs` for password hashing and password comparison.

The backend must hash passwords before storing them and use the corresponding comparison mechanism during authentication.

### 7.2 Password Requirements

All passwords must meet the following minimum requirements:

- At least 8 characters.
- Must satisfy the platform's password strength validation requirements.

The backend must enforce these requirements during registration, password changes, and password resets.

### 7.3 Change Password

Authenticated users can change their passwords by providing:

- Current password.
- New password.
- Password confirmation, if required by validation.

The backend must:

1. Verify the current password.
2. Validate the new password against the password requirements.
3. Hash the new password.
4. Save the updated password.
5. Update `passwordChangedAt`.

**Token Invalidation:**

After a successful password change, all previously issued access tokens must become invalid.

The backend must compare the token's issued-at timestamp (`iat`) with the user's `passwordChangedAt` value.

Any token issued before the password change must be rejected.

### 7.4 Forgot Password

Users can request a password reset using their registered email address.

The process:

1. Receive the email address.
2. Generate a cryptographically secure six-digit numeric reset code.
3. Hash the reset code before storing it.
4. Store the hashed code in the database.
5. Set the reset code expiration to 10 minutes.
6. Send the original reset code to the user's email.
7. Allow the user to verify the submitted code.

The API must avoid exposing whether an email address is registered.

### 7.5 Reset Password

The backend must verify that:

- The submitted reset code matches the stored hashed code.
- The reset code has not expired.
- The reset process has been verified.
- The new password meets the password requirements.

After a successful reset:

- Hash and save the new password.
- Clear reset-related fields.
- Update `passwordChangedAt`.
- Invalidate all previously issued access tokens.

---

## 8. Logout

Logout removes the authentication cookie from the user's browser.

The backend must clear the cookie using compatible cookie options, including its path and other relevant attributes.

The frontend must:

- Clear its authentication state.
- Remove user-specific cached API data.
- Redirect the user to the appropriate public page.

Since Stayra does not use Refresh Tokens, users must log in again after their Access Token expires.

---

## 9. Frontend Authentication Handling

The frontend uses Redux Toolkit to manage authentication-related UI state.

The frontend authentication state is used to:

- Determine whether the user is authenticated.
- Display the appropriate navigation.
- Protect frontend routes.
- Show role-specific interfaces.

This state is not a security boundary. The backend remains responsible for authentication and authorization.

### 9.1 Authentication Initialization

When the application starts:

1. The frontend requests the current authentication state from the backend.
2. The backend validates the authentication cookie.
3. The frontend updates its authentication state based on the response.
4. Protected pages and navigation are rendered accordingly.

The frontend must handle loading and unauthenticated states without exposing protected information.

### 9.2 Logout State

After logout, the frontend must:

- Clear the authentication state.
- Remove user-specific cached API data.
- Redirect the user to the appropriate public page.

---

## 10. Security Requirements

The following practices must be enforced:

- Never store plain-text passwords.
- Never expose JWT secrets or sensitive environment variables.
- Never trust role values sent by the frontend.
- Assign the `hotel_owner` role only as part of the admin's hotel approval transaction.
- Validate incoming requests.
- Enforce the minimum password requirements.
- Use secure cookie settings in production.
- Protect sensitive routes with backend middleware.
- Verify resource ownership on every relevant operation.
- Avoid exposing sensitive information in API responses.
- Use HTTPS in production.
- Ensure password reset codes are securely generated, hashed before storage, expire after 10 minutes, and cannot be reused.
- Invalidate previously issued access tokens after a password change or successful password reset.
- Avoid exposing authentication tokens or password reset codes in logs or error messages.

---

## 11. Related Database Fields

The authentication system relies on user fields defined in `DATABASE_SCHEMA.md`.

The main fields include:

| Field                   | Purpose                                                                        |
| ----------------------- | ------------------------------------------------------------------------------ |
| `id`                    | Unique user identifier.                                                        |
| `email`                 | User login identifier.                                                         |
| `password`              | Hashed password.                                                               |
| `role`                  | User authorization role.                                                       |
| `active`                | Account activation status.                                                     |
| `passwordChangedAt`     | Tracks the last password change and supports invalidating older access tokens. |
| `passwordResetCode`     | Hashed password recovery code.                                                 |
| `passwordResetExpires`  | Password recovery expiration timestamp.                                        |
| `passwordResetVerified` | Indicates successful reset-code verification.                                  |

---

**Document Status:** Updated Draft
