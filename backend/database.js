const { Sequelize } = require('sequelize');

const sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: process.env.DATABASE_STORAGE || require('path').join(__dirname, 'database.sqlite'), // File-based DB
    logging: false
});

module.exports = sequelize;
