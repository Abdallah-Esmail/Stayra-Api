import { DataTypes } from "sequelize";
import { sequelize } from "../config/database.js";

const Room = sequelize.define(
  "Room",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    hotelId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "hotel_id",
    },
    roomNumber: {
      type: DataTypes.STRING,
      allowNull: false,
      field: "room_number",
    },
    type: {
      type: DataTypes.ENUM("single", "double", "suite", "deluxe"),
      allowNull: false,
    },
    pricePerNight: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      validate: {
        min: 0,
      },
      field: "price_per_night",
      get() {
        const rawValue = this.getDataValue("pricePerNight");
        return rawValue === null || rawValue === undefined
          ? null
          : Number(rawValue);
      },
    },
    capacity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: {
        min: 1,
      },
    },
    status: {
      type: DataTypes.ENUM("available", "maintenance", "unAvailable"),
      allowNull: false,
      defaultValue: "available",
    },
    description: {
      type: DataTypes.TEXT,
    },
    amenities: {
      type: DataTypes.TEXT,
      defaultValue: "[]",
      get() {
        const rawValue = this.getDataValue("amenities");
        try {
          return rawValue ? JSON.parse(rawValue) : [];
        } catch {
          return [];
        }
      },
      set(value) {
        if (!Array.isArray(value)) {
          throw new Error("amenities must be an array of strings");
        }
        this.setDataValue("amenities", JSON.stringify(value));
      },
    },
    mainImage: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { notEmpty: true },
      field: "main_image",
    },
    imageUrls: {
      type: DataTypes.TEXT,
      field: "image_urls",
      defaultValue: "[]",
      get() {
        const rawValue = this.getDataValue("imageUrls");
        try {
          return rawValue ? JSON.parse(rawValue) : [];
        } catch {
          return [];
        }
      },
      set(value) {
        if (!Array.isArray(value)) {
          throw new Error("image_urls must be an array of strings");
        }
        this.setDataValue("imageUrls", JSON.stringify(value));
      },
    },
  },
  {
    timestamps: true,
    createdAt: true,
    updatedAt: false,
    indexes: [
      {
        unique: true,
        fields: ["hotel_id", "room_number"],
      },
    ],
  },
);

export default Room;
