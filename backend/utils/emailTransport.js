const nodemailer = require('nodemailer');

function createEmailTransport(options) {
    return nodemailer.createTransport(
        process.env.PILOT_LOCAL_MODE === 'true' ? { jsonTransport: true } : options
    );
}

module.exports = { createEmailTransport };
