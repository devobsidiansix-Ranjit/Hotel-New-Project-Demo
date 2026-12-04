const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');

const getJwtSecret = () => process.env.JWT_SECRET;

const ensureDbConnected = (res) => {
    if (mongoose.connection.readyState !== 1) {
        res.status(503).json({
            message: 'Database connection unavailable. Please verify MONGO_URI and MongoDB Atlas Network Access (whitelist 0.0.0.0/0).'
        });
        return false;
    }
    return true;
};

const signToken = (payload) => {
    const secret = getJwtSecret();
    if (!secret) {
        throw new Error('JWT_SECRET is not configured on the server.');
    }
    return jwt.sign(payload, secret, { expiresIn: '30d' });
};

// Register User
router.post('/register', async (req, res) => {
    if (!ensureDbConnected(res)) return;
    try {
        const { firstName, lastName, email, password, phone } = req.body;
        const normalizedEmail = email ? email.toLowerCase().trim() : '';

        let user = await User.findOne({ email: normalizedEmail });
        if (user) {
            return res.status(400).json({ message: 'User already exists' });
        }

        user = new User({ firstName, lastName, email: normalizedEmail, password, phone });
        await user.save();

        const token = signToken({ id: user._id });

        res.status(201).json({
            _id: user._id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            role: user.role,
            token
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Function to automatically seed and ensure Super Admin account exists
const seedSuperAdmin = async () => {
    const superAdminEmail = process.env.SUPERADMIN_EMAIL?.trim();
    const superAdminPassword = process.env.SUPERADMIN_PASSWORD;

    if (!superAdminEmail || !superAdminPassword) {
        console.warn('[AUTH] SUPERADMIN_EMAIL or SUPERADMIN_PASSWORD not set; skipping Super Admin seeding.');
        return;
    }
    if (mongoose.connection.readyState !== 1) {
        return;
    }
    try {
        let superAdmin = await User.findOne({ email: superAdminEmail.toLowerCase() });
        if (!superAdmin) {
            superAdmin = new User({
                firstName: 'Super',
                lastName: 'Admin',
                email: superAdminEmail.toLowerCase(),
                password: superAdminPassword,
                phone: '916267276957',
                role: 'superadmin'
            });
            await superAdmin.save();
            console.log(`[AUTH] Super Admin account created: ${superAdminEmail}`);
        } else if (superAdmin.role !== 'superadmin') {
            superAdmin.role = 'superadmin';
            await superAdmin.save();
            console.log(`[AUTH] Super Admin role updated for: ${superAdminEmail}`);
        }
    } catch (err) {
        console.error('[AUTH] Super Admin seeding error:', err.message);
    }
};

// Seed immediately only if Mongoose is already connected; otherwise server.js invokes seedSuperAdmin on connect
if (mongoose.connection.readyState === 1) {
    seedSuperAdmin();
}

// Dedicated Super Admin Login Route
router.post('/super-admin-login', async (req, res) => {
    if (!ensureDbConnected(res)) return;
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const normalizedEmail = email.toLowerCase().trim();
        let user = await User.findOne({ email: normalizedEmail });

        // Auto-seed on demand if database was cleared while server was running
        if (!user && process.env.SUPERADMIN_EMAIL && normalizedEmail === process.env.SUPERADMIN_EMAIL.toLowerCase().trim()) {
            await seedSuperAdmin();
            user = await User.findOne({ email: normalizedEmail });
        }

        if (!user) {
            return res.status(401).json({ message: 'Invalid Super Admin credentials' });
        }

        const isMatch = await user.matchPassword(password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid Super Admin credentials' });
        }

        if (user.role !== 'superadmin') {
            return res.status(403).json({ message: 'Access denied. You do not have Super Admin privileges.' });
        }

        const token = signToken({ id: user._id, role: user.role });

        res.json({
            _id: user._id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            role: user.role,
            isSuperAdmin: true,
            token
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Login User
router.post('/login', async (req, res) => {
    if (!ensureDbConnected(res)) return;
    try {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const normalizedEmail = email.toLowerCase().trim();
        let user = await User.findOne({ email: normalizedEmail });
        if (!user && email !== normalizedEmail) {
            user = await User.findOne({ email: email.trim() });
        }
        if (!user) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const isMatch = await user.matchPassword(password);
        if (!isMatch) {
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const token = signToken({ id: user._id, role: user.role });

        res.json({
            _id: user._id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            role: user.role,
            isSuperAdmin: user.role === 'superadmin',
            token
        });
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

const { OAuth2Client } = require('google-auth-library');
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// Google Login
router.post('/google', async (req, res) => {
    if (!ensureDbConnected(res)) return;
    try {
        const { token: googleToken } = req.body;
        
        const ticket = await client.verifyIdToken({
            idToken: googleToken,
            audience: process.env.GOOGLE_CLIENT_ID
        });

        const payload = ticket.getPayload();
        const { email, given_name, family_name, sub: googleId } = payload;

        let user = await User.findOne({ email });

        if (!user) {
            // Create user if not exists
            user = new User({
                firstName: given_name,
                lastName: family_name || '',
                email: email,
                password: Math.random().toString(36).slice(-10), // Random password for google users
                isGoogleUser: true,
                googleId: googleId
            });
            await user.save();
        }

        const token = signToken({ id: user._id });

        res.json({
            _id: user._id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            role: user.role,
            token
        });
    } catch (err) {
        console.error('Google Auth Error:', err);
        res.status(500).json({ message: 'Google authentication failed' });
    }
});

router.seedSuperAdmin = seedSuperAdmin;
module.exports = router;
