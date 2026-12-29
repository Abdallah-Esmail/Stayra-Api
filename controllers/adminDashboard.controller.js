import { Op } from "sequelize";
import { sequelize } from "../config/database.js";
import { Booking, Room } from "../models/index.js";
import asyncWrapper from "../middlewares/asyncWrapper.js";
import httpStatusText from "../utils/httpStatusText.js";
import appError from "../utils/appError.js";

// Same hold window used in booking.controller.js
const HOLD_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Timezone constants
const DASHBOARD_TIMEZONE = process.env.DASHBOARD_TIMEZONE || "Africa/Cairo";
const CHART_PERIODS = ["week", "month", "year"];
const WEEK_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// Today's calendar date (year, month, day) in the dashboard timezone
const getLocalToday = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DASHBOARD_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { year: get("year"), month: get("month"), day: get("day") };
};

const toDateString = (date) => date.toISOString().slice(0, 10);

// GET /api/v1/dashboard/stats
const getStatsCards = asyncWrapper(async (req, res, next) => {
  const now = new Date();
  const holdCutoff = new Date(now.getTime() - HOLD_MS);
  const yearAgo = new Date(now.getTime() - 365 * DAY_MS);

  // A booking blocks a room if it is confirmed, or pending and still within the hold window
  const activeBookingFilter = {
    [Op.or]: [
      { status: "confirmed" },
      { status: "pending", createdAt: { [Op.gt]: holdCutoff } },
    ],
  };

  const [
    totalRooms,
    occupiedRooms,
    totalBookings,
    pendingBookings,
    totalRevenue,
    checkIns,
    checkOuts,
  ] = await Promise.all([
    Room.count(),
    // Only room ids (grouped) that are occupied today, no full records
    Booking.findAll({
      attributes: ["roomId"],
      where: {
        ...activeBookingFilter,
        checkIn: { [Op.lte]: now },
        checkOut: { [Op.gt]: now },
      },
      group: ["roomId"],
      raw: true,
    }),
    Booking.count({ where: { status: "confirmed" } }),
    // Expired holds are only cancelled lazily, so ignore stale pending rows
    Booking.count({
      where: { status: "pending", createdAt: { [Op.gt]: holdCutoff } },
    }),
    // Successful payments only: paid and not refunded
    Booking.sum("totalPrice", {
      where: {
        isPaid: true,
        [Op.or]: [{ isRefunded: false }, { isRefunded: null }],
      },
    }),
    Booking.count({
      where: { status: "confirmed", checkIn: { [Op.between]: [yearAgo, now] } },
    }),
    Booking.count({
      where: {
        status: "confirmed",
        checkOut: { [Op.between]: [yearAgo, now] },
      },
    }),
  ]);

  const availableWhere = { status: "available" };
  if (occupiedRooms.length > 0) {
    availableWhere.id = { [Op.notIn]: occupiedRooms.map((b) => b.roomId) };
  }
  const availableRooms = await Room.count({ where: availableWhere });

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: {
      totalRooms,
      availableRooms,
      totalBookings,
      pendingBookings,
      totalRevenue: Number(totalRevenue) || 0,
      checkInsLast365Days: checkIns,
      checkOutsLast365Days: checkOuts,
    },
  });
});

// GET /api/v1/dashboard/room-availability
const getRoomAvailability = asyncWrapper(async (req, res, next) => {
  const { year, month, day } = getLocalToday();
  const today = toDateString(new Date(Date.UTC(year, month - 1, day)));
  const holdCutoff = new Date(Date.now() - HOLD_MS);

  const [totalRooms, occupiedRows, bookedRows] = await Promise.all([
    Room.count(),
    // Guests in the room now: checked in, not checked out, booking still valid
    Booking.findAll({
      attributes: ["roomId"],
      where: {
        checkedInAt: { [Op.ne]: null },
        checkedOutAt: null,
        status: { [Op.ne]: "cancelled" },
        isRefunded: { [Op.not]: true },
      },
      group: ["roomId"],
      raw: true,
    }),
    // Not-yet-arrived bookings covering today that block the room (same rule as getRoomBookings)
    Booking.findAll({
      attributes: ["roomId", "status", "isPaid"],
      where: {
        checkedInAt: null,
        isRefunded: { [Op.not]: true },
        checkIn: { [Op.lte]: today },
        checkOut: { [Op.gt]: today },
        [Op.or]: [
          { status: "confirmed" },
          { status: "pending", createdAt: { [Op.gt]: holdCutoff } },
        ],
      },
      group: ["roomId", "status", "isPaid"],
      raw: true,
    }),
  ]);

  // Sets prevent double-counting a room with several or overlapping bookings
  const occupiedIds = new Set(occupiedRows.map((row) => row.roomId));
  const reservedIds = new Set();
  const blockedIds = new Set(occupiedIds);

  bookedRows.forEach((row) => {
    blockedIds.add(row.roomId);
    if (
      row.status === "confirmed" &&
      row.isPaid &&
      !occupiedIds.has(row.roomId)
    ) {
      reservedIds.add(row.roomId);
    }
  });

  // Available: bookable status and not occupied, reserved or held
  const availableWhere = { status: "available" };
  if (blockedIds.size > 0) {
    availableWhere.id = { [Op.notIn]: [...blockedIds] };
  }
  const available = await Room.count({ where: availableWhere });

  const occupied = occupiedIds.size;
  const reserved = reservedIds.size;
  const occupancyRate =
    totalRooms > 0 ? Math.round((occupied / totalRooms) * 10000) / 100 : 0;

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: {
      date: today,
      totalRooms,
      available,
      occupied,
      reserved,
      occupancyRate,
    },
  });
});

// GET	/api/v1/dashboard/bookings-chart?period=week

const getBookingsChart = asyncWrapper(async (req, res, next) => {
  const { period = "week" } = req.query;

  if (!CHART_PERIODS.includes(period)) {
    return next(
      new appError(
        "period must be one of: week, month, year",
        400,
        httpStatusText.FAIL,
      ),
    );
  }

  // Calendar arithmetic is done on plain dates (UTC used only as a calendar)
  const { year, month, day } = getLocalToday();
  const today = new Date(Date.UTC(year, month - 1, day));

  let start;
  let end;
  let labels;
  let part;

  if (period === "week") {
    // Monday to Sunday
    start = new Date(today);
    start.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
    end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 7);
    labels = WEEK_LABELS;
    part = "ISODOW"; // 1 = Monday ... 7 = Sunday
  } else if (period === "month") {
    start = new Date(Date.UTC(year, month - 1, 1));
    end = new Date(Date.UTC(year, month, 1));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    labels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
    part = "DAY";
  } else {
    start = new Date(Date.UTC(year, 0, 1));
    end = new Date(Date.UTC(year + 1, 0, 1));
    labels = MONTH_LABELS;
    part = "MONTH";
  }

  // Real column name (handles underscored models) converted to the dashboard timezone
  const createdAtColumn = Booking.getAttributes().createdAt.field;
  const localCreatedAt = `("${createdAtColumn}" AT TIME ZONE ${sequelize.escape(
    DASHBOARD_TIMEZONE,
  )})`;

  // One aggregated query: count of bookings per bucket, all statuses
  const rows = await Booking.findAll({
    attributes: [
      [
        sequelize.literal(`EXTRACT(${part} FROM ${localCreatedAt})::int`),
        "bucket",
      ],
      [sequelize.fn("COUNT", sequelize.literal("*")), "count"],
    ],
    where: sequelize.literal(
      `${localCreatedAt} >= ${sequelize.escape(
        toDateString(start),
      )} AND ${localCreatedAt} < ${sequelize.escape(toDateString(end))}`,
    ),
    group: ["bucket"],
    raw: true,
  });

  const counts = {};
  rows.forEach((row) => {
    counts[row.bucket] = Number(row.count);
  });

  // Fill empty days/months with zero
  const chartData = labels.map((label, i) => ({
    label,
    count: counts[i + 1] || 0,
  }));
  const totalBookings = chartData.reduce((sum, item) => sum + item.count, 0);

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: { totalBookings, period, chartData },
  });
});

// GET	/api/v1/dashboard/revenue-chart?period=7days

const REVENUE_PERIODS = ["7days", "30days", "12months"];

// Amount charged on Stripe = totalPrice + tax (see checkoutSession)
const TAX_PERCENT = Number(process.env.TAX_PERCENT);
const amountMultiplier = 1 + (Number.isFinite(TAX_PERCENT) ? TAX_PERCENT : 0);

const toMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

// GET /api/v1/dashboard/revenue-chart?period=7days|30days|12months
const getRevenueChart = asyncWrapper(async (req, res, next) => {
  const { period = "7days" } = req.query;

  if (!REVENUE_PERIODS.includes(period)) {
    return next(
      new appError(
        "period must be one of: 7days, 30days, 12months",
        400,
        httpStatusText.FAIL,
      ),
    );
  }

  // Calendar arithmetic is done on plain dates (UTC used only as a calendar)
  const { year, month, day } = getLocalToday();

  // Build every bucket up front so empty days/months come back as zero
  const buckets = [];
  let start;
  let end;
  let bucketFormat;

  if (period === "12months") {
    // Current month and the 11 before it
    start = new Date(Date.UTC(year, month - 1 - 11, 1));
    end = new Date(Date.UTC(year, month, 1));
    bucketFormat = "YYYY-MM";
    for (let i = 0; i < 12; i += 1) {
      const d = new Date(Date.UTC(year, month - 1 - 11 + i, 1));
      buckets.push({
        key: toDateString(d).slice(0, 7),
        date: toDateString(d).slice(0, 7),
        label: `${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
      });
    }
  } else {
    // Last 7 or 30 days, including today
    const days = period === "7days" ? 7 : 30;
    start = new Date(Date.UTC(year, month - 1, day - (days - 1)));
    end = new Date(Date.UTC(year, month - 1, day + 1));
    bucketFormat = "YYYY-MM-DD";
    for (let i = 0; i < days; i += 1) {
      const d = new Date(
        Date.UTC(
          start.getUTCFullYear(),
          start.getUTCMonth(),
          start.getUTCDate() + i,
        ),
      );
      buckets.push({
        key: toDateString(d),
        date: toDateString(d),
        label: `${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCDate()}`,
      });
    }
  }

  const { totalPrice, paidAt, refundedAt } = Booking.getAttributes();
  const timezone = sequelize.escape(DASHBOARD_TIMEZONE);

  // One aggregated query per metric: summed amount per bucket
  const sumByBucket = (flag, dateColumn) => {
    const local = `("${dateColumn}" AT TIME ZONE ${timezone})`;
    return Booking.findAll({
      attributes: [
        [
          sequelize.literal(
            `to_char(${local}, ${sequelize.escape(bucketFormat)})`,
          ),
          "bucket",
        ],
        [
          sequelize.literal(
            `SUM(ROUND("${totalPrice.field}" * ${amountMultiplier}, 2))`,
          ),
          "amount",
        ],
      ],
      where: {
        [Op.and]: [
          { [flag]: true },
          sequelize.literal(
            `${local} >= ${sequelize.escape(
              toDateString(start),
            )} AND ${local} < ${sequelize.escape(toDateString(end))}`,
          ),
        ],
      },
      group: ["bucket"],
      raw: true,
    });
  };

  const [paymentRows, refundRows] = await Promise.all([
    sumByBucket("isPaid", paidAt.field),
    sumByBucket("isRefunded", refundedAt.field),
  ]);

  const payments = {};
  paymentRows.forEach((row) => {
    payments[row.bucket] = toMoney(row.amount);
  });
  const refunds = {};
  refundRows.forEach((row) => {
    refunds[row.bucket] = toMoney(row.amount);
  });

  const chartData = buckets.map(({ key, date, label }) => {
    const grossPayments = payments[key] || 0;
    const refunded = refunds[key] || 0;
    return {
      label,
      date,
      grossPayments,
      refunds: refunded,
      netRevenue: toMoney(grossPayments - refunded),
    };
  });

  const grossPayments = toMoney(
    chartData.reduce((sum, item) => sum + item.grossPayments, 0),
  );
  const totalRefunds = toMoney(
    chartData.reduce((sum, item) => sum + item.refunds, 0),
  );

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: {
      period,
      grossPayments,
      refunds: totalRefunds,
      netRevenue: toMoney(grossPayments - totalRefunds),
      chartData,
    },
  });
});

export default {
  getStatsCards,
  getBookingsChart,
  getRevenueChart,
  getRoomAvailability,
};
