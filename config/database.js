import { Sequelize } from "sequelize";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

const sequelize = new Sequelize(process.env.DATABASE_URL, {
  dialect: "postgres",

  // Explicitly load PostgreSQL driver
  dialectModule: pg,

  dialectOptions: {
    ssl: {
      require: true,
      rejectUnauthorized: false,
    },
  },

  logging: false,

  pool: {
    max: 5,
    min: 0,
    acquire: 30000,
    idle: 10000,
  },
});

const dbConnection = async () => {
  try {
    await sequelize.authenticate();
    console.log("Connected to PostgreSQL (Supabase) successfully!");
  } catch (error) {
    console.error("Unable to connect to PostgreSQL:", error);
    throw error;
  }
};

export { sequelize };
export default dbConnection;
