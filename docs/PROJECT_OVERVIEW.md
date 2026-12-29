# Stayra – Project Overview

## 1. Project Description

Stayra is a multi-hotel booking platform that allows customers to discover, compare, and book rooms across multiple hotels through a single platform.

The platform enables customers to submit hotel registration requests. After approval by a Platform Administrator, the customer becomes a Hotel Owner and can manage their property, control room availability, and handle customer bookings through a dedicated dashboard.

Stayra connects customers with hotel owners while providing a centralized platform for managing hotel listings, reservations, and platform operations.

## 2. Project Goals

The main goals of Stayra are:

- Provide a centralized platform for discovering and booking hotels.
- Allow customers to submit hotel registration requests.
- Enable approved hotel owners to manage their own hotels.
- Enable hotel owners to manage rooms, pricing, availability, and bookings.
- Provide customers with a simple and reliable booking experience.
- Ensure secure data access and isolation between different hotels.
- Provide platform administrators with centralized management capabilities.
- Build a scalable architecture that supports future expansion.

## 3. System Actors

### 3.1 Customer

A customer can:

- Create an account and log in.
- Browse and search for approved hotels.
- View hotel details and available rooms.
- Filter and sort search results.
- Check room availability based on dates and guest count.
- Book rooms (only customers can create bookings).
- View and manage personal bookings.
- Submit a hotel registration request.
- Update and resubmit their rejected hotel registration request.

A customer remains a customer while their hotel registration request is pending or rejected.

### 3.2 Hotel Owner

A Hotel Owner is a customer whose hotel registration request has been approved by a Platform Administrator.

A hotel owner can:

- Manage their own hotel.
- Manage hotel information.
- Manage rooms, prices, and availability.
- View and manage hotel bookings.
- Perform customer check-in and check-out for their hotel's bookings.
- Access a hotel-specific dashboard and statistics.

**Ownership Constraints:**

- Each hotel owner can own only one hotel.
- A hotel cannot have multiple owners.
- Hotel staff accounts and staff management are not supported.
- The Hotel Owner role is assigned only after hotel registration approval.
- Hotel owners cannot create bookings.

### 3.3 Platform Administrator

The platform administrator can:

- Manage platform users.
- Review hotel registration requests.
- Approve or reject hotel registrations.
- Manage hotels across the platform.
- Monitor platform activity.
- Access platform-wide statistics.

When approving a hotel registration request, the Platform Administrator triggers the customer's role upgrade to `hotel_owner`.

The hotel approval and user role upgrade must be performed within the same database transaction.

Platform administrators cannot perform customer check-in or check-out operations. They also cannot create bookings.

## 4. Core Features

### 4.1 Customer Features

- Authentication and account management.
- Hotel discovery and search.
- Hotel details and room listings.
- Hotel filtering and sorting.
- Room availability checking.
- Booking management.
- Payment processing.
- Hotel registration requests.
- Updating and resubmitting rejected hotel registration requests.

### 4.2 Hotel Management Features

- Hotel registration request submission by customers.
- Hotel registration review and approval workflow.
- Hotel profile management after approval.
- Room management.
- Pricing and availability management.
- Booking management.
- Customer check-in and check-out.
- Hotel dashboard and analytics.

### 4.3 Platform Administration Features

- Hotel registration request review.
- Hotel approval and rejection.
- Customer role upgrade upon hotel approval.
- User management.
- Hotel management.
- Platform overview and analytics.

## 5. High-Level System Architecture

Stayra follows a client-server architecture.

### 5.1 Frontend

A web application responsible for:

- User interfaces and navigation.
- Authentication flows.
- Hotel discovery and booking experiences.
- Customer dashboards.
- Hotel owner dashboards.
- Platform administration dashboard.
- API communication and state management.

### 5.2 Backend

A RESTful API responsible for:

- Business logic and application rules.
- Authentication and authorization.
- Hotel registration and approval.
- Hotel management.
- Room management.
- Booking and availability management.
- Payment processing.
- Data validation and error handling.
- Hotel-level data isolation.

### 5.3 Database

A relational database responsible for storing:

- Users and authentication-related data.
- Hotels and hotel ownership.
- Rooms and room availability.
- Bookings and payment records.
- Platform-related data.

## 6. Business Scope

Stayra operates as a multi-hotel booking platform rather than a single-hotel booking application.

### 6.1 Hotel Ownership

- Each hotel owner is associated with one hotel only.
- Each customer can submit a registration request for one hotel only.
- Hotel owners cannot register or manage multiple hotels.
- Each hotel is managed directly by its owner.
- Hotel staff accounts are outside the current project scope.
- Every hotel must have an associated owner.

### 6.2 Hotel Registration and Approval

- Authenticated customers can submit hotel registration requests.
- Newly registered hotels must have `pending` status.
- Submitting a registration request does not automatically upgrade the customer's role.
- Newly registered hotels require Platform Administrator approval.
- Customers remain `customer` until their hotel registration is approved.
- When a Platform Administrator approves a hotel, the associated customer's role is upgraded to `hotel_owner`.
- Hotel approval and user role upgrade must happen within the same database transaction.
- If either operation fails, the transaction must be rolled back.
- Rejected hotel registrations do not result in a role upgrade.
- Customers can update and resubmit their rejected hotel registration requests.
- Resubmitted hotels return to `pending` status.
- Newly registered, pending, or rejected hotels must remain hidden from customers.
- Only approved hotels can be publicly listed and receive customer bookings.
- Platform administrators are responsible for approving or rejecting hotel registration requests.

### 6.3 Data Isolation

- Hotel owners can only access and manage their own hotel's data.
- Customers can browse approved hotels across the platform.
- Customers can only access their own personal booking information.
- Customers can only update their own rejected hotel registration requests.
- Platform administrators have centralized management access.
- All authorization and ownership checks must be enforced on the backend.

### 6.4 Bookings and Pricing

- Only customers can create bookings. Hotel owners and platform administrators cannot.
- Room prices already include tax. A booking's total price is the number of nights multiplied by the price per night, calculated by the backend.
- A pending booking holds its room for a limited time (15 minutes by default, configured with `BOOKING_HOLD_MINUTES`).
- Confirmed bookings cannot be cancelled until the cancellation and refund policies are defined.
- Automatic refunds are not implemented yet: a payment that arrives after the hold expired is not confirmed and is logged for manual refund.

## 7. Technology Stack

### 7.1 Frontend

- Next.js
- React
- TypeScript
- Redux Toolkit
- RTK Query
- CSS / Styling Framework

### 7.2 Backend

- Node.js
- Express.js
- Sequelize ORM
- RESTful API

### 7.3 Database and Infrastructure

- PostgreSQL
- Supabase
- Cloudinary for image storage

### 7.4 Development Tools

- Git and GitHub
- Postman
- Environment Variables
- Sequelize CLI
- Database Migrations

## 8. Project Constraints and Architectural Principles

- Use a modular and maintainable project structure.
- Follow separation of concerns.
- Keep business logic separate from route definitions.
- Apply authentication and role-based authorization.
- Enforce hotel-level data isolation on the backend.
- Validate all incoming requests.
- Never trust client-provided ownership or authorization information.
- Use database transactions for critical operations when necessary.
- Hotel approval and customer role upgrade must be atomic.
- Handle booking availability and overlapping reservations correctly.
- Prevent unauthorized access to hotel resources.
- Keep sensitive credentials and configuration in environment variables.
- Use database migrations to manage schema changes.
- Ensure pending and rejected hotels cannot receive bookings.
- Enforce all business rules on the backend.

## 9. Future Considerations

The architecture should allow future support for:

- Advanced hotel search and filtering.
- Reviews and ratings.
- Promotional offers and discounts.
- Advanced reporting and analytics.
- Notifications and email integrations.
- Additional payment methods.
- Advanced booking policies.
- Hotel staff management if required in the future.

## 10. Document Information

- **Project Name:** Stayra
- **Project Type:** Multi-Hotel Booking Platform
- **Document:** Project Overview
- **Status:** Updated Draft
- **Architecture Direction:** Multi-Hotel Platform
