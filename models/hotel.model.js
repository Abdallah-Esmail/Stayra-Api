import { DataTypes } from "sequelize";
import { sequelize } from "../config/database.js";

const Hotel = sequelize.define(
  "Hotel",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    ownerId: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true, // one hotel per owner
      field: "owner_id",
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { notEmpty: true },
    },
    slug: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
      validate: { notEmpty: true },
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { notEmpty: true },
    },
    address: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { notEmpty: true },
    },
    city: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { notEmpty: true },
    },
    country: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { notEmpty: true },
    },
    phone: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { notEmpty: true },
    },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      validate: { isEmail: true },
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
    status: {
      type: DataTypes.ENUM("pending", "approved", "rejected"),
      allowNull: false,
      defaultValue: "pending",
    },
    rejectionReason: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: "rejection_reason",
    },
  },
  {
    timestamps: true,
    indexes: [{ fields: ["status", "city"] }],
  },
);

export default Hotel;
