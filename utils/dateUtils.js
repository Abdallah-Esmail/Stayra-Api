const DEFAULT_TIMEZONE = "Africa/Cairo";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Today's date as "YYYY-MM-DD" in the platform timezone (DASHBOARD_TIMEZONE),
// not in the server's timezone. "YYYY-MM-DD" strings compare correctly with
// < and > because the format is zero-padded.
export const getTodayInTimezone = (
  timeZone = process.env.DASHBOARD_TIMEZONE || DEFAULT_TIMEZONE,
) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

// Number of nights between two "YYYY-MM-DD" dates.
// Date.parse reads both as UTC midnight, so the result is always a whole number.
export const calculateNights = (checkIn, checkOut) =>
  Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / MS_PER_DAY);
