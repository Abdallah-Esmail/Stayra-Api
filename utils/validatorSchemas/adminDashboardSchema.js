import { query } from "express-validator";
import validatorMiddleware from "../../middlewares/validationMiddleware.js";

const BOOKINGS_CHART_PERIODS = ["week", "month", "year"];
const REVENUE_CHART_PERIODS = ["7days", "30days", "12months"];

// Shared by the admin dashboard and the owner dashboard
export const bookingsChartValidator = [
  query("period")
    .optional()
    .isIn(BOOKINGS_CHART_PERIODS)
    .withMessage(`period must be one of: ${BOOKINGS_CHART_PERIODS.join(", ")}`),
  validatorMiddleware,
];

export const revenueChartValidator = [
  query("period")
    .optional()
    .isIn(REVENUE_CHART_PERIODS)
    .withMessage(`period must be one of: ${REVENUE_CHART_PERIODS.join(", ")}`),
  validatorMiddleware,
];
