# Stayra – Backend Setup

## 1. Introduction

This document explains how to install, configure, and run the Stayra backend locally.

Stayra Backend is built with Node.js and Express.js and uses PostgreSQL as its database.

---

## 2. Prerequisites

Make sure the following tools are installed:

- Node.js
- npm
- Git

The project uses Supabase PostgreSQL, so a local PostgreSQL installation is not required when using the configured Supabase database.

---

## 3. Project Structure (Scaffolding)

The backend follows a modular MVC-style architecture to organize application responsibilities and maintain separation of concerns.

### 3.1 Directory Structure

```text
backend/
├── config/
├── controllers/
├── models/
├── routes/
├── middlewares/
├── services/
├── validators/
├── utils/
├── migrations/
├── index.js
├── .env
├── .env.example
├── .gitignore
└── package.json
```

_Note: This is the documented target structure. Directory names should be adjusted to match the actual project structure._

### 3.2 Directory Responsibilities

| Directory      | Responsibility                                                                             |
| -------------- | ------------------------------------------------------------------------------------------ |
| `config/`      | Application and external service configurations, such as database, Cloudinary, and email.  |
| `controllers/` | Handles incoming requests and sends HTTP responses.                                        |
| `models/`      | Defines Sequelize models and database relationships.                                       |
| `routes/`      | Defines API endpoints and connects them to middleware and controllers.                     |
| `middlewares/` | Contains authentication, authorization, error handling, and request-processing middleware. |
| `services/`    | Contains business logic and operations that can be reused across controllers.              |
| `validators/`  | Contains request validation rules (in this project: `utils/validatorSchemas/`).                                                         |
| `utils/`       | Contains reusable helper functions and utility classes.                                    |
| `migrations/`  | Contains database schema changes managed by Sequelize                                      |

### 3.3 Main Files

| File           | Responsibility                                                                    |
| -------------- | --------------------------------------------------------------------------------- |
| `index.js`     | Application entry point. Initializes and starts the Express server.               |
| `.env`         | Stores local environment variables and secrets.                                   |
| `.env.example` | Documents the required environment variable names without exposing secret values. |
| `.gitignore`   | Specifies files and directories excluded from Git.                                |
| `package.json` | Defines project dependencies and npm scripts.                                     |

### 3.4 Adding New Features

When adding a new feature:

1. Define the required Sequelize models and relationships.
2. Create migrations for database changes.
3. Add request validation rules.
4. Implement the business logic in the appropriate service.
5. Create controller functions to handle HTTP requests.
6. Define API routes and attach the required middleware.
7. Test the feature through Swagger or the available API testing tools.

Keep business logic separate from HTTP request handling whenever possible.

---

## 4. Backend Installation

### 4.1 Install Dependencies

Navigate to the backend directory:

```bash
cd backend
npm install
```

### 4.2 Environment Variables

Create a `.env` file in the backend root directory.

Use the following structure:

```env
PORT=8000
NODE_ENV=development

# Database
DB_DIALECT=postgres
DATABASE_URL=

# Cloudinary
CLOUD_NAME=
API_KEY=
API_SECRET=

# JWT
JWT_SECRET_KEY=
JWT_EXPIRE_TIME=7d

# Timezone (dashboard dates and the booking check-in date rules)
DASHBOARD_TIMEZONE=Africa/Cairo

# Email Settings
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=
EMAIL_PASS=

# Stripe
STRIPE_SECRET=
STRIPE_WEBHOOK_SECRET=

# Bookings
# How long a pending booking holds its room, in minutes
BOOKING_HOLD_MINUTES=15

# Frontend (CORS origin and Stripe success/cancel redirect URLs)
CLIENT_URL=
```

Replace the empty values with your own credentials.

Room prices already include tax, so there is no tax variable.

**Important:**

- Never commit `.env` files to version control.
- Keep all secrets on the backend.
- Do not expose private API keys through frontend environment variables.
- Use separate credentials for development and production.
- Keep the JWT expiration consistent with the authentication documentation.

---

## 5. Database Setup

Stayra uses:

- PostgreSQL as the database.
- Supabase as the database hosting provider.
- Sequelize as the ORM.

Set `DATABASE_URL` to your Supabase PostgreSQL connection string.

### 5.1 Run Database Migrations

After configuring the database connection, run:

```bash
npm run db:migrate
```

This command applies pending Sequelize migrations.

---

## 6. Running the Backend

### Development

```bash
npm run start:dev
```

### Production

```bash
npm run start:prod
```

The backend runs on port `8000` by default.

---

## 7. External Services Configuration

### 7.1 Supabase

Supabase provides the PostgreSQL database used by Stayra.

Configure the database connection using `DATABASE_URL`.

### 7.2 Cloudinary

Cloudinary is used for image storage and management.

Configure:

- `CLOUD_NAME`
- `API_KEY`
- `API_SECRET`

### 7.3 Stripe

Stripe handles payment processing.

Configure:

- `STRIPE_SECRET`
- `STRIPE_WEBHOOK_SECRET`

The webhook endpoint must be configured in the Stripe Dashboard to point to the backend webhook route (`POST /webhook-checkout`). The route must be registered with `express.raw({ type: "application/json" })` before `express.json()`.

Use Stripe test credentials during development.

### 7.4 Email Service

Stayra uses Nodemailer with Gmail SMTP for email delivery.

Configure:

- `EMAIL_HOST`
- `EMAIL_PORT`
- `EMAIL_USER`
- `EMAIL_PASS`

For Gmail, use an App Password rather than your regular account password.

---

## 8. Code Quality

The backend includes ESLint and Prettier configuration.

Run linting:

```bash
npm run lint
```

Automatically fix supported lint issues:

```bash
npm run lint:fix
```

---

## 9. Available Backend Scripts

| Command              | Description                                           |
| -------------------- | ----------------------------------------------------- |
| `npm run start:dev`  | Starts the backend in development mode using Nodemon. |
| `npm run start:prod` | Starts the backend in production mode.                |
| `npm run db:migrate` | Runs pending Sequelize migrations.                    |
| `npm run lint`       | Checks code quality using ESLint.                     |
| `npm run lint:fix`   | Automatically fixes supported lint issues.            |

---

## 10. Troubleshooting

### Database Connection Errors

- Verify `DATABASE_URL`.
- Check Supabase database availability.
- Verify the connection credentials.
- Check the database SSL configuration.

### CORS Errors

- Verify `CLIENT_URL`.
- Ensure the backend CORS configuration allows the correct frontend origin.
- Ensure credentials are enabled when using cookie-based authentication.

### Missing Environment Variables

- Make sure the backend `.env` file exists.
- Verify variable names.
- Restart the backend after changing environment variables.

### Migration Errors

- Verify database connectivity.
- Check whether the migration has already been applied.
- Review the migration error and database schema.

### Stripe Webhook Errors

- Verify the webhook endpoint.
- Verify `STRIPE_WEBHOOK_SECRET`.
- Ensure the webhook request body is handled using the required raw-body configuration.

---

**Document Status:** Updated Draft
